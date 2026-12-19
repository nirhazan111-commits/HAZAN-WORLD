'use strict';
/*
 * HAZAN WORLD — Multiplayer Server
 * ---------------------------------
 * One shared world for 10+ players over WebSocket (package: ws).
 * Single file, no database: all state lives in memory and resets on restart.
 *
 * Run:  npm install && npm start
 * Port: process.env.PORT (Render/Railway set it automatically) or 8080.
 *
 * Protocol (JSON messages)
 * Client -> Server:
 *   {type:"join", name:"Nir"}                       must be the first message
 *   {type:"state", x,y,z, ry, hp?, weapon?}         send ~10 times per second
 *   {type:"chat", text:"..."}
 *   {type:"raidStart", houseId:"house-3"}          I started breaking into this house
 *   {type:"raidEnd",   houseId:"house-3"}          break-in finished/cancelled (cancels pending alert)
 *   {type:"missionStart",    missionId:12}
 *   {type:"missionComplete", missionId:12}
 *   {type:"zombieHit", zombieId:"z7", damage:25}   client reports a hit; server applies it
 *
 * Server -> Client:
 *   {type:"welcome", playerId, houseId, players:[...], zombies:[...], missions:{...}}
 *   {type:"playerJoined", player:{id,name,houseId,...}}
 *   {type:"playerLeft", playerId}
 *   {type:"playerState", playerId, x,y,z, ry, hp, weapon, t}
 *   {type:"zombies", zombies:[{id,x,y,z,hp,kind}], t}     broadcast 5 times per second
 *   {type:"zombieDied", zombieId, byPlayerId}
 *   {type:"raidAlert", houseId, byName, at}               sent to the house OWNER only,
 *                                                         exactly 20s after raidStart
 *   {type:"missionStarted",   missionId, byName}
 *   {type:"missionCompleted", missionId, byName}
 *   {type:"chat", from, name, text, t}
 *   {type:"error", message}
 */

const http = require('http');
const { WebSocketServer } = require('ws');

const PORT = Number(process.env.PORT) || 8080;
const MAX_PLAYERS = 50;            // comfortably above the 10+ target
const WORLD_BOUND = 220;           // zombies wander inside +/- this range
const ZOMBIE_COUNT = 30;
const RAID_ALERT_DELAY_MS = 20000; // owner is alerted 20 seconds after break-in starts
const ZOMBIE_TICK_MS = 200;        // zombie simulation + broadcast rate (5/sec)
const HEARTBEAT_MS = 30000;

// ---------------------------------------------------------------------------
// HTTP server: health check for Render/Railway + hosts the WebSocket server.
// ---------------------------------------------------------------------------
const httpServer = http.createServer((req, res) => {
  if (req.url === '/health' || req.url === '/') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({
      game: 'HAZAN WORLD',
      ok: true,
      players: players.size,
      zombies: zombies.size,
      uptimeSec: Math.round(process.uptime()),
    }));
  } else {
    res.writeHead(404);
    res.end();
  }
});

const wss = new WebSocketServer({ server: httpServer });

// ---------------------------------------------------------------------------
// World state
// ---------------------------------------------------------------------------
const players = new Map();   // playerId -> player object (incl. ws)
const zombies = new Map();   // zombieId -> {id,x,y,z,hp,maxHp,kind,angle,speed}
const missions = new Map();  // missionId -> {status:'active'|'done', byName}
const pendingRaidAlerts = new Map(); // houseId -> timeout handle

// Houses: house-1 .. house-12, one per player, first free house wins.
const HOUSES = Array.from({ length: 12 }, (_, i) => 'house-' + (i + 1));

function freeHouse() {
  const taken = new Set([...players.values()].map((p) => p.houseId));
  return HOUSES.find((h) => !taken.has(h)) || null; // null = houses full, player still plays
}

let nextPlayerNum = 1;
let nextZombieNum = 1;

function spawnZombie(kind) {
  const id = 'z' + nextZombieNum++;
  // Spawn away from the town centre so players are not jumped at spawn.
  let x = 0, zPos = 0;
  do {
    x = rand(-WORLD_BOUND, WORLD_BOUND);
    zPos = rand(-WORLD_BOUND, WORLD_BOUND);
  } while (Math.hypot(x, zPos) < 40);
  const stats = {
    normal: { hp: 100, speed: 1.2 },
    mini:   { hp: 40,  speed: 2.2 },
    giant:  { hp: 350, speed: 0.7 },
    bomber: { hp: 80,  speed: 1.5 },
  }[kind] || { hp: 100, speed: 1.2 };
  const z = {
    id, x, y: 0, z: zPos,
    hp: stats.hp, maxHp: stats.hp, kind,
    angle: rand(0, Math.PI * 2),
    speed: stats.speed,
  };
  zombies.set(id, z);
  return z;
}

function seedZombies() {
  zombies.clear();
  const kinds = ['normal', 'normal', 'normal', 'mini', 'normal', 'giant', 'normal', 'bomber'];
  for (let i = 0; i < ZOMBIE_COUNT; i++) spawnZombie(kinds[i % kinds.length]);
}

function rand(min, max) { return min + Math.random() * (max - min); }
function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }
function num(v, fallback) { const n = Number(v); return Number.isFinite(n) ? n : fallback; }
function cleanText(v, maxLen) {
  return String(v == null ? '' : v).replace(/[<>\u0000-\u001f]/g, '').trim().slice(0, maxLen);
}

function publicPlayer(p) {
  return {
    id: p.id, name: p.name, houseId: p.houseId,
    x: p.x, y: p.y, z: p.z, ry: p.ry, hp: p.hp, weapon: p.weapon,
  };
}

function publicZombie(z) {
  return { id: z.id, x: round2(z.x), y: z.y, z: round2(z.z), hp: z.hp, kind: z.kind };
}
function round2(v) { return Math.round(v * 100) / 100; }

function send(ws, obj) {
  if (ws && ws.readyState === ws.OPEN) {
    try { ws.send(JSON.stringify(obj)); } catch (_) { /* socket closing */ }
  }
}

function broadcast(obj, exceptPlayerId) {
  const data = JSON.stringify(obj);
  for (const p of players.values()) {
    if (p.id === exceptPlayerId) continue;
    if (p.ws.readyState === p.ws.OPEN) {
      try { p.ws.send(data); } catch (_) { /* ignore */ }
    }
  }
}

function playerByHouse(houseId) {
  for (const p of players.values()) if (p.houseId === houseId) return p;
  return null;
}

// ---------------------------------------------------------------------------
// Zombie simulation: simple wander, broadcast to everyone.
// ---------------------------------------------------------------------------
setInterval(() => {
  if (zombies.size === 0) return;
  const dt = ZOMBIE_TICK_MS / 1000;
  for (const z of zombies.values()) {
    if (Math.random() < 0.02) z.angle = rand(0, Math.PI * 2); // change direction sometimes
    z.x = clamp(z.x + Math.cos(z.angle) * z.speed * dt, -WORLD_BOUND, WORLD_BOUND);
    z.z = clamp(z.z + Math.sin(z.angle) * z.speed * dt, -WORLD_BOUND, WORLD_BOUND);
  }
  broadcast({ type: 'zombies', zombies: [...zombies.values()].map(publicZombie), t: Date.now() });
}, ZOMBIE_TICK_MS);

// ---------------------------------------------------------------------------
// Connections
// ---------------------------------------------------------------------------
wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });

  let player = null;

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch (_) { return; }
    if (!msg || typeof msg.type !== 'string') return;

    // --- join must come first -------------------------------------------------
    if (msg.type === 'join') {
      if (player) return; // already joined
      if (players.size >= MAX_PLAYERS) {
        send(ws, { type: 'error', message: 'השרת מלא, נסה שוב מאוחר יותר' });
        ws.close();
        return;
      }
      const id = 'p' + nextPlayerNum++;
      player = {
        id,
        name: cleanText(msg.name, 24) || 'שחקן',
        houseId: freeHouse(),
        x: 0, y: 0, z: 0, ry: 0, hp: 100, weapon: null,
        ws,
      };
      players.set(id, player);
      send(ws, {
        type: 'welcome',
        playerId: id,
        houseId: player.houseId,
        players: [...players.values()].map(publicPlayer),
        zombies: [...zombies.values()].map(publicZombie),
        missions: Object.fromEntries(missions),
      });
      broadcast({ type: 'playerJoined', player: publicPlayer(player) }, id);
      console.log(`[+] ${player.name} (${id}) joined, house=${player.houseId}, online=${players.size}`);
      return;
    }

    if (!player) return; // ignore everything before join

    switch (msg.type) {
      case 'state': {
        player.x = num(msg.x, player.x);
        player.y = num(msg.y, player.y);
        player.z = num(msg.z, player.z);
        player.ry = num(msg.ry, player.ry);
        if (msg.hp != null) player.hp = clamp(num(msg.hp, player.hp), 0, 100);
        if (msg.weapon != null) player.weapon = cleanText(msg.weapon, 32) || null;
        broadcast({
          type: 'playerState', playerId: player.id,
          x: player.x, y: player.y, z: player.z, ry: player.ry,
          hp: player.hp, weapon: player.weapon, t: Date.now(),
        }, player.id);
        break;
      }

      case 'chat': {
        const text = cleanText(msg.text, 200);
        if (!text) return;
        broadcast({ type: 'chat', from: player.id, name: player.name, text, t: Date.now() });
        break;
      }

      case 'raidStart': {
        const houseId = cleanText(msg.houseId, 16);
        const owner = playerByHouse(houseId);
        if (!owner || owner.id === player.id) return;      // not someone else's house
        if (pendingRaidAlerts.has(houseId)) return;        // alert already scheduled
        const byName = player.name;
        const timer = setTimeout(() => {
          pendingRaidAlerts.delete(houseId);
          const currentOwner = playerByHouse(houseId);
          if (currentOwner) {
            send(currentOwner.ws, { type: 'raidAlert', houseId, byName, at: Date.now() });
            console.log(`[!] raid alert -> ${currentOwner.name} (house ${houseId}, by ${byName})`);
          }
        }, RAID_ALERT_DELAY_MS);
        if (timer.unref) timer.unref();
        pendingRaidAlerts.set(houseId, timer);
        break;
      }

      case 'raidEnd': {
        const houseId = cleanText(msg.houseId, 16);
        const timer = pendingRaidAlerts.get(houseId);
        if (timer) { clearTimeout(timer); pendingRaidAlerts.delete(houseId); }
        break;
      }

      case 'missionStart': {
        const missionId = num(msg.missionId, NaN);
        if (!Number.isFinite(missionId)) return;
        missions.set(missionId, { status: 'active', byName: player.name });
        broadcast({ type: 'missionStarted', missionId, byName: player.name });
        break;
      }

      case 'missionComplete': {
        const missionId = num(msg.missionId, NaN);
        if (!Number.isFinite(missionId)) return;
        missions.set(missionId, { status: 'done', byName: player.name });
        broadcast({ type: 'missionCompleted', missionId, byName: player.name });
        break;
      }

      case 'zombieHit': {
        const z = zombies.get(cleanText(msg.zombieId, 16));
        if (!z) return;
        z.hp -= clamp(num(msg.damage, 0), 0, 500);
        if (z.hp <= 0) {
          zombies.delete(z.id);
          broadcast({ type: 'zombieDied', zombieId: z.id, byPlayerId: player.id });
          setTimeout(() => spawnZombie(z.kind), 15000); // respawn elsewhere later
        }
        break;
      }

      default:
        break; // unknown message types are ignored
    }
  });

  function cleanup() {
    if (!player) return;
    players.delete(player.id);
    // Cancel a pending raid alert if the house owner left.
    if (player.houseId && pendingRaidAlerts.has(player.houseId)) {
      clearTimeout(pendingRaidAlerts.get(player.houseId));
      pendingRaidAlerts.delete(player.houseId);
    }
    broadcast({ type: 'playerLeft', playerId: player.id });
    console.log(`[-] ${player.name} (${player.id}) left, online=${players.size}`);
    player = null;
  }

  ws.on('close', cleanup);
  ws.on('error', cleanup);
});

// Drop dead connections.
const heartbeat = setInterval(() => {
  for (const client of wss.clients) {
    if (client.isAlive === false) { client.terminate(); continue; }
    client.isAlive = false;
    try { client.ping(); } catch (_) { /* ignore */ }
  }
}, HEARTBEAT_MS);
heartbeat.unref?.();

seedZombies();
httpServer.listen(PORT, () => {
  console.log(`HAZAN WORLD server listening on port ${PORT} (ws + /health)`);
});

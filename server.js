'use strict';
/*
 * HAZAN WORLD — Multiplayer Server (v2: shared world state)
 * ----------------------------------------------------------
 * One shared world for 10+ players over WebSocket (package: ws).
 * Single file, no database: all state lives in memory and resets on restart.
 *
 * Run:  npm install && npm start
 * Port: process.env.PORT (Render/Railway set it automatically) or 8080.
 *
 * Protocol (JSON messages) — v1 messages unchanged, v2 additions marked [+].
 *
 * Client -> Server:
 *   {type:"join", name:"Nir"}                       must be the first message
 *   {type:"state", x,y,z, ry, hp?, weapon?}         send ~10 times per second
 *   {type:"chat", text:"..."}
 *   {type:"raidStart", houseId:"house-3"}          I started breaking into this house
 *   {type:"raidEnd",   houseId:"house-3"}          break-in finished/cancelled (cancels pending alert)
 *   {type:"missionStart",    missionId:12}
 *   {type:"missionComplete", missionId:12}
 *   {type:"zombieHit", zombieId:"z7", damage:25}   client reports a hit; server applies it
 *   [+] {type:"bikeMove", bikeId:"bike-1", x,y,z, ry?}   I moved/parked this motorcycle
 *   [+] {type:"trunkGet", bikeId:"bike-1"}               request trunk contents
 *   [+] {type:"trunkSet", bikeId:"bike-1", items:[...]}  replace trunk contents (store items)
 *   [+] {type:"trunkTake", bikeId:"bike-1", index:0}     take one item out of the trunk
 *        (or {type:"trunkTake", bikeId, itemId:"..."})
 *   [+] {type:"dropItem", item:{...}, x,y,z}             drop an item on the ground
 *   [+] {type:"pickupItem", dropId:"d3"}                 pick up a dropped item
 *   [+] {type:"wardrobeGet", houseId:"house-3"}          request a house wardrobe's contents
 *        (owner always; anyone else only while he has an active raidStart on that house)
 *   [+] {type:"wardrobeSet", houseId, items:[...]}       owner only: replace own wardrobe contents
 *   [+] {type:"wardrobeTake", houseId, index:0}          take one item (owner, or raider with
 *        (or {type:"wardrobeTake", houseId, itemId})     an active raidStart on that house)
 *
 * Server -> Client:
 *   {type:"welcome", playerId, houseId, players:[...], zombies:[...], missions:{...},
 *    [+] bikes:[...], trunks:{bikeId:[items]}, drops:[...], wardrobe:[items] (own house)}
 *   {type:"playerJoined", player:{id,name,houseId,...}}
 *   {type:"playerLeft", playerId}
 *   {type:"playerState", playerId, x,y,z, ry, hp, weapon, t}
 *   {type:"zombies", zombies:[{id,x,y,z,hp,maxHp,kind,zone}], t}   broadcast 5 times per second
 *   {type:"zombieDied", zombieId, byPlayerId}     a killed zombie is gone for good;
 *                                                 population is topped up later by a NEW
 *                                                 zombie (new id) spawning in a far zone
 *   {type:"raidAlert", houseId, byName, at}       sent to the house OWNER only,
 *                                                 exactly 20s after raidStart
 *   {type:"missionStarted",   missionId, byName}
 *   {type:"missionCompleted", missionId, byName}
 *   {type:"chat", from, name, text, t}
 *   [+] {type:"bikes", bikes:[{id,x,y,z,ry}]}                    full canonical motorcycle list
 *   [+] {type:"trunk", bikeId, items:[...], byName?}             trunk contents (reply + broadcast on change)
 *   [+] {type:"itemDropped", drop:{dropId,item,x,y,z,byPlayerId,byName}}
 *   [+] {type:"itemPickedUp", dropId, item, byPlayerId, byName}  broadcast to all
 *   [+] {type:"wardrobe", houseId, items:[...]}                  sent to the owner and the requester
 *   {type:"error", message}
 *
 * Idle kick: a player who sends no messages at all (state counts, socket
 * pings/pongs do NOT) for IDLE_KICK_MS (default 10 minutes) is disconnected;
 * the normal close flow broadcasts playerLeft and frees his house.
 *
 * Items are plain sanitized objects: {itemId?, kind, name, qty, rarity?}.
 * A client may also send a bare string item, stored as {kind:<string>, name:<string>, qty:1}.
 */

const http = require('http');
const { WebSocketServer } = require('ws');

const PORT = Number(process.env.PORT) || 8080;
const MAX_PLAYERS = 50;            // comfortably above the 10+ target
const WORLD_BOUND = 220;           // zombies wander inside +/- this range
const POS_BOUND = 400;             // accepted client positions clamp to +/- this
const ZOMBIE_COUNT = 30;
const RAID_ALERT_DELAY_MS = 20000; // owner is alerted 20 seconds after break-in starts
const ZOMBIE_TICK_MS = 200;        // zombie simulation + broadcast rate (5/sec)
const HEARTBEAT_MS = 30000;
const MAX_MSG_BYTES = 65536;       // drop oversized messages
const MAX_TRUNK_ITEMS = 16;        // per motorcycle trunk (game UI uses 4 slots)
const MAX_WARDROBE_ITEMS = 64;     // per house wardrobe
const MAX_DROPS = 200;             // ground drops alive at once (oldest evicted)
const ZOMBIE_TOPUP_DELAY_MS = 20000; // dead zombie is replaced by a NEW one, far away, later
const IDLE_KICK_MS = Number(process.env.IDLE_KICK_MS) || 600000; // 10 min with no player messages -> disconnect
const IDLE_SWEEP_MS = Number(process.env.IDLE_SWEEP_MS) || Math.min(30000, Math.max(250, Math.floor(IDLE_KICK_MS / 4)));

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
      bikes: BIKES.length,
      drops: drops.size,
      uptimeSec: Math.round(process.uptime()),
    }));
  } else {
    res.writeHead(404);
    res.end();
  }
});

const wss = new WebSocketServer({ server: httpServer, maxPayload: MAX_MSG_BYTES });

// ---------------------------------------------------------------------------
// Helpers: sanitizing / validation. Every client value passes through these.
// ---------------------------------------------------------------------------
function rand(min, max) { return min + Math.random() * (max - min); }
function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }
function num(v, fallback) { const n = Number(v); return Number.isFinite(n) ? n : fallback; }
function cleanText(v, maxLen) {
  return String(v == null ? '' : v).replace(/[<>\u0000-\u001f]/g, '').trim().slice(0, maxLen);
}
function round2(v) { return Math.round(v * 100) / 100; }
function cleanPos(v, fallback) { return clamp(num(v, fallback), -POS_BOUND, POS_BOUND); }

// One inventory item, sanitized. Returns null for junk input.
function cleanItem(raw) {
  if (raw == null) return null;
  if (typeof raw === 'string') {
    const s = cleanText(raw, 48);
    return s ? { kind: s, name: s, qty: 1 } : null;
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) return null;
  const kind = cleanText(raw.kind || raw.type || raw.id || raw.itemId, 40);
  const name = cleanText(raw.name || raw.kind || raw.type, 64);
  if (!kind && !name) return null;
  const item = {
    kind: kind || 'item',
    name: name || kind,
    qty: clamp(Math.floor(num(raw.qty != null ? raw.qty : raw.count, 1)), 1, 9999),
  };
  const itemId = cleanText(raw.itemId || raw.id, 48);
  if (itemId) item.itemId = itemId;
  const rarity = cleanText(raw.rarity, 20);
  if (rarity) item.rarity = rarity;
  return item;
}

// A whole item list, sanitized and capped. Non-array input becomes [].
function cleanItemList(raw, cap) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const entry of raw) {
    const item = cleanItem(entry);
    if (item) out.push(item);
    if (out.length >= cap) break;
  }
  return out;
}

// Pick which entry a "take" refers to: explicit itemId wins, else numeric index.
function takeIndex(list, msg) {
  const wantId = cleanText(msg.itemId || msg.id, 48);
  if (wantId) {
    const i = list.findIndex((it) => it.itemId === wantId || it.kind === wantId);
    if (i >= 0) return i;
  }
  const idx = Math.floor(num(msg.index, -1));
  return idx >= 0 && idx < list.length ? idx : -1;
}

// ---------------------------------------------------------------------------
// World state (all in memory; resets on server restart)
// ---------------------------------------------------------------------------
const players = new Map();   // playerId -> player object (incl. ws)
const zombies = new Map();   // zombieId -> {id,x,y,z,hp,maxHp,kind,zone,angle,speed}
const missions = new Map();  // missionId -> {status:'active'|'done', byName}
const pendingRaidAlerts = new Map(); // houseId -> timeout handle
const activeRaids = new Map();       // houseId -> Set of raider playerIds (raidStart..raidEnd)
const trunks = new Map();    // bikeId -> [items]
const drops = new Map();     // dropId -> {dropId,item,x,y,z,byPlayerId,byName,at}
const wardrobes = new Map(); // houseId -> [items]

// Houses: house-1 .. house-12, one per player, first free house wins.
// A house is never given to two players at the same time: assignment scans
// the houses currently held by connected players only.
const HOUSES = Array.from({ length: 12 }, (_, i) => 'house-' + (i + 1));

function freeHouse() {
  const taken = new Set([...players.values()].map((p) => p.houseId));
  return HOUSES.find((h) => !taken.has(h)) || null; // null = houses full, player still plays
}

// Motorcycles: ONE canonical list owned by the server. Every client gets the
// exact same list in `welcome` and in every `bikes` broadcast, so no player
// can see a bike another player does not.
const BIKES = [
  { id: 'bike-1', x: 12,  y: 0, z: 16,  ry: 0.4 },
  { id: 'bike-2', x: -14, y: 0, z: 18,  ry: -0.3 },
  { id: 'bike-3', x: 20,  y: 0, z: -12, ry: 1.2 },
  { id: 'bike-4', x: -22, y: 0, z: -16, ry: 2.1 },
  { id: 'bike-5', x: 46,  y: 0, z: 40,  ry: 0.9 },
  { id: 'bike-6', x: -52, y: 0, z: 44,  ry: -1.4 },
  { id: 'bike-7', x: 60,  y: 0, z: -48, ry: 2.8 },
  { id: 'bike-8', x: -64, y: 0, z: -52, ry: 0.1 },
];
const bikeById = new Map(BIKES.map((b) => [b.id, b]));
for (const b of BIKES) trunks.set(b.id, []);
for (const h of HOUSES) wardrobes.set(h, []);

function publicBike(b) { return { id: b.id, x: round2(b.x), y: b.y, z: round2(b.z), ry: round2(b.ry || 0) }; }
function allBikes() { return BIKES.map(publicBike); }
function allTrunks() { return Object.fromEntries([...trunks].map(([k, v]) => [k, v.map((i) => ({ ...i }))])); }
function allDrops() { return [...drops.values()].map(publicDrop); }
function publicDrop(d) {
  return { dropId: d.dropId, item: { ...d.item }, x: round2(d.x), y: d.y, z: round2(d.z), byPlayerId: d.byPlayerId, byName: d.byName };
}

// ---------------------------------------------------------------------------
// Zombies: HP by type, scaled by zone difficulty. Zone is derived from the
// spawn distance from the town centre: near zones are weak (early game),
// far zones scale up gradually (late game).
// ---------------------------------------------------------------------------
const ZOMBIE_BASE = {
  normal: { hp: 100, speed: 1.2 },
  mini:   { hp: 40,  speed: 2.2 },
  giant:  { hp: 350, speed: 0.7 },
  bomber: { hp: 80,  speed: 1.5 },
};
// distance from centre -> {zone, hp multiplier}
function zoneFor(x, z) {
  const d = Math.hypot(x, z);
  if (d < 80)  return { zone: 1, mult: 1.0 };
  if (d < 130) return { zone: 2, mult: 1.4 };
  if (d < 175) return { zone: 3, mult: 2.0 };
  return { zone: 4, mult: 2.8 };
}

let nextPlayerNum = 1;
let nextZombieNum = 1;
let nextDropNum = 1;

function spawnZombie(kind, farZone) {
  const id = 'z' + nextZombieNum++;
  // Spawn away from the town centre so players are not jumped at spawn.
  // farZone spawns (population top-up after a kill) go to the outer zones.
  let x = 0, zPos = 0, tries = 0;
  do {
    x = rand(-WORLD_BOUND, WORLD_BOUND);
    zPos = rand(-WORLD_BOUND, WORLD_BOUND);
    tries++;
  } while ((Math.hypot(x, zPos) < 40 || (farZone && Math.hypot(x, zPos) < 150)) && tries < 40);
  const base = ZOMBIE_BASE[kind] || ZOMBIE_BASE.normal;
  const { zone, mult } = zoneFor(x, zPos);
  const hp = Math.round(base.hp * mult);
  const z = {
    id, x, y: 0, z: zPos,
    hp, maxHp: hp, kind, zone,
    angle: rand(0, Math.PI * 2),
    speed: base.speed,
  };
  zombies.set(id, z);
  return z;
}

function seedZombies() {
  zombies.clear();
  const kinds = ['normal', 'normal', 'normal', 'mini', 'normal', 'giant', 'normal', 'bomber'];
  for (let i = 0; i < ZOMBIE_COUNT; i++) spawnZombie(kinds[i % kinds.length], false);
}

function publicPlayer(p) {
  return {
    id: p.id, name: p.name, houseId: p.houseId,
    x: p.x, y: p.y, z: p.z, ry: p.ry, hp: p.hp, weapon: p.weapon,
  };
}

function publicZombie(z) {
  return { id: z.id, x: round2(z.x), y: z.y, z: round2(z.z), hp: z.hp, maxHp: z.maxHp, kind: z.kind, zone: z.zone };
}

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

// May this player access this house's wardrobe right now?
// The owner always may. Anyone else only while he has an active raid on
// that house (raidStart sent, raidEnd not yet sent) — the same raid flow
// that drives the 20-second owner alert.
function canAccessWardrobe(player, houseId) {
  if (player.houseId === houseId) return true;
  const raiders = activeRaids.get(houseId);
  return !!(raiders && raiders.has(player.id));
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
    if (raw && raw.length > MAX_MSG_BYTES) return;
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
        lastActivity: Date.now(), // last real client message (join/state/...); pongs do NOT count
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
        bikes: allBikes(),
        trunks: allTrunks(),
        drops: allDrops(),
        wardrobe: player.houseId ? [...(wardrobes.get(player.houseId) || [])] : [],
      });
      broadcast({ type: 'playerJoined', player: publicPlayer(player) }, id);
      console.log(`[+] ${player.name} (${id}) joined, house=${player.houseId}, online=${players.size}`);
      return;
    }

    if (!player) return; // ignore everything before join

    // Any real message from the player counts as activity for the idle kick.
    // (Deliberately NOT updated on pong: an AFK tab still answers pings.)
    player.lastActivity = Date.now();

    switch (msg.type) {
      case 'state': {
        player.x = cleanPos(msg.x, player.x);
        player.y = num(msg.y, player.y);
        player.z = cleanPos(msg.z, player.z);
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
        // Mark the raid active: this is what unlocks wardrobe access below.
        if (!activeRaids.has(houseId)) activeRaids.set(houseId, new Set());
        activeRaids.get(houseId).add(player.id);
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
        const raiders = activeRaids.get(houseId);
        if (raiders) {
          raiders.delete(player.id);
          if (raiders.size === 0) activeRaids.delete(houseId);
        }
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
        if (!z) return; // unknown or already dead — a dead zombie stays dead
        z.hp -= clamp(num(msg.damage, 0), 0, 500);
        if (z.hp <= 0) {
          zombies.delete(z.id); // permanent: this zombie id never comes back
          broadcast({ type: 'zombieDied', zombieId: z.id, byPlayerId: player.id });
          // Keep the population up with a BRAND-NEW zombie (new id) that
          // spawns later in a far zone — never a resurrection in place.
          const kind = z.kind;
          const t = setTimeout(() => spawnZombie(kind, true), ZOMBIE_TOPUP_DELAY_MS);
          if (t.unref) t.unref();
        }
        break;
      }

      // --- Motorcycles --------------------------------------------------------
      case 'bikeMove': {
        const bike = bikeById.get(cleanText(msg.bikeId || msg.id, 16));
        if (!bike) return;
        bike.x = cleanPos(msg.x, bike.x);
        bike.y = num(msg.y, bike.y);
        bike.z = cleanPos(msg.z, bike.z);
        bike.ry = num(msg.ry, bike.ry);
        broadcast({ type: 'bikes', bikes: allBikes() });
        break;
      }

      // --- Motorcycle trunks (shared: anyone may store / take) ----------------
      case 'trunkGet': {
        const bikeId = cleanText(msg.bikeId || msg.id, 16);
        if (!bikeById.has(bikeId)) return;
        send(ws, { type: 'trunk', bikeId, items: trunks.get(bikeId).map((i) => ({ ...i })) });
        break;
      }

      case 'trunkSet': {
        const bikeId = cleanText(msg.bikeId || msg.id, 16);
        if (!bikeById.has(bikeId)) return;
        const items = cleanItemList(msg.items, MAX_TRUNK_ITEMS);
        trunks.set(bikeId, items);
        broadcast({ type: 'trunk', bikeId, items: items.map((i) => ({ ...i })), byName: player.name });
        break;
      }

      case 'trunkTake': {
        const bikeId = cleanText(msg.bikeId || msg.id, 16);
        if (!bikeById.has(bikeId)) return;
        const list = trunks.get(bikeId);
        const idx = takeIndex(list, msg);
        if (idx < 0) return;
        const [taken] = list.splice(idx, 1);
        broadcast({ type: 'trunk', bikeId, items: list.map((i) => ({ ...i })), byName: player.name });
        send(ws, { type: 'trunkTook', bikeId, item: { ...taken } });
        break;
      }

      // --- Dropped items on the ground (shared) --------------------------------
      case 'dropItem': {
        const item = cleanItem(msg.item != null ? msg.item : msg.itemId);
        if (!item) return;
        if (drops.size >= MAX_DROPS) {
          // Evict the oldest drop to keep the list bounded.
          drops.delete(drops.keys().next().value);
        }
        const drop = {
          dropId: 'd' + nextDropNum++,
          item,
          x: cleanPos(msg.x, player.x),
          y: num(msg.y, player.y),
          z: cleanPos(msg.z, player.z),
          byPlayerId: player.id,
          byName: player.name,
          at: Date.now(),
        };
        drops.set(drop.dropId, drop);
        broadcast({ type: 'itemDropped', drop: publicDrop(drop) });
        break;
      }

      case 'pickupItem': {
        const dropId = cleanText(msg.dropId || msg.id, 16);
        const drop = drops.get(dropId);
        if (!drop) return; // already picked up by someone else / never existed
        drops.delete(dropId);
        broadcast({ type: 'itemPickedUp', dropId, item: { ...drop.item }, byPlayerId: player.id, byName: player.name });
        break;
      }

      // --- House wardrobes (server-side, raid-gated for non-owners) ------------
      case 'wardrobeGet': {
        const houseId = cleanText(msg.houseId, 16);
        if (!wardrobes.has(houseId)) return;
        if (!canAccessWardrobe(player, houseId)) {
          send(ws, { type: 'error', message: 'אין גישה לארון הזה' });
          return;
        }
        send(ws, { type: 'wardrobe', houseId, items: wardrobes.get(houseId).map((i) => ({ ...i })) });
        break;
      }

      case 'wardrobeSet': {
        const houseId = cleanText(msg.houseId, 16);
        if (!wardrobes.has(houseId)) return;
        if (player.houseId !== houseId) { // only the owner stores in his own wardrobe
          send(ws, { type: 'error', message: 'רק בעל הבית יכול לאחסן בארון שלו' });
          return;
        }
        const items = cleanItemList(msg.items, MAX_WARDROBE_ITEMS);
        wardrobes.set(houseId, items);
        send(ws, { type: 'wardrobe', houseId, items: items.map((i) => ({ ...i })) });
        break;
      }

      case 'wardrobeTake': {
        const houseId = cleanText(msg.houseId, 16);
        if (!wardrobes.has(houseId)) return;
        if (!canAccessWardrobe(player, houseId)) {
          send(ws, { type: 'error', message: 'אין גישה לארון הזה' });
          return;
        }
        const list = wardrobes.get(houseId);
        const idx = takeIndex(list, msg);
        if (idx < 0) return;
        const [taken] = list.splice(idx, 1);
        send(ws, { type: 'wardrobeTook', houseId, item: { ...taken } });
        send(ws, { type: 'wardrobe', houseId, items: list.map((i) => ({ ...i })) });
        const owner = playerByHouse(houseId);
        if (owner && owner.id !== player.id) {
          send(owner.ws, { type: 'wardrobe', houseId, items: list.map((i) => ({ ...i })), byName: player.name });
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
    // This player is no longer raiding anyone.
    for (const [houseId, raiders] of activeRaids) {
      raiders.delete(player.id);
      if (raiders.size === 0) activeRaids.delete(houseId);
    }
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

// Idle kick: disconnect players who sent no messages for IDLE_KICK_MS.
// Closing the socket runs the normal cleanup: playerLeft is broadcast and
// the player's house is freed, exactly like a voluntary disconnect.
const idleSweep = setInterval(() => {
  const now = Date.now();
  const idle = [...players.values()].filter((p) => now - (p.lastActivity || 0) > IDLE_KICK_MS);
  for (const p of idle) {
    console.log(`[idle] kicking ${p.name} (${p.id}) after ${Math.round((now - p.lastActivity) / 1000)}s without messages`);
    send(p.ws, { type: 'error', message: 'נותקת מהשרת בגלל חוסר פעילות' });
    try { p.ws.close(1000, 'idle'); } catch (_) { /* ignore */ }
    const t = setTimeout(() => { try { p.ws.terminate(); } catch (_) { /* ignore */ } }, 1000);
    if (t.unref) t.unref();
  }
}, IDLE_SWEEP_MS);
idleSweep.unref?.();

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

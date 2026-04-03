import express from 'express';
import { createServer as createViteServer } from 'vite';
import { Server } from 'socket.io';
import Database from 'better-sqlite3';
import path from 'path';
import { fileURLToPath } from 'url';
import { Redis } from '@upstash/redis';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const db = new Database('game.db');

// Initialize DB for generic document storage
db.exec(`
  CREATE TABLE IF NOT EXISTS documents (
    path TEXT PRIMARY KEY,
    data TEXT
  );
`);

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json());

  app.get('/api/health', (req, res) => res.json({ status: 'ok' }));

  // --- Redis Matchmaking API ---
  const getRedisClient = () => {
    const url = process.env.VITE_UPSTASH_REDIS_REST_URL;
    const token = process.env.VITE_UPSTASH_REDIS_REST_TOKEN;
    if (!url || !token) return null;
    return new Redis({ url, token });
  };

  app.post('/api/matchmaking/join', async (req, res) => {
    const redis = getRedisClient();
    if (!redis) return res.status(500).json({ error: 'Redis not configured' });
    
    try {
      const { playerData } = req.body;
      const uid = playerData.uid;
      
      // 1. Set status and data first to avoid race conditions
      // This ensures that if someone pops us, they can find our status/data
      await redis.set(`player_status:${uid}`, JSON.stringify({ status: 'searching' }), { ex: 60 });
      await redis.set(`player_data:${uid}`, JSON.stringify(playerData), { ex: 60 });

      // 2. Check if there's someone waiting
      let waitingPlayer = null;
      
      // Attempt to find a valid waiting player
      while (true) {
        const waitingUid = await redis.lpop('matchmaking_queue');
        if (!waitingUid) break;
        
        // Skip self if somehow in queue
        if (waitingUid === uid) continue;
        
        // Check if this player is still searching
        const wpStatusStr = await redis.get(`player_status:${waitingUid}`);
        if (wpStatusStr) {
          const wpStatus = typeof wpStatusStr === 'string' ? JSON.parse(wpStatusStr) : wpStatusStr;
          if (wpStatus.status === 'searching') {
            const wpDataStr = await redis.get(`player_data:${waitingUid}`);
            if (wpDataStr) {
              waitingPlayer = typeof wpDataStr === 'string' ? JSON.parse(wpDataStr) : wpDataStr;
              break;
            }
          }
        }
        // If not searching, they are stale or already matched, skip them
      }
      
      if (waitingPlayer) {
        // Match found!
        const matchId = `match_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
        const matchData = {
          id: matchId,
          player1: waitingPlayer,
          player2: playerData,
          status: 'playing',
          createdAt: Date.now()
        };
        
        // Store match data
        await redis.set(`match:${matchId}`, JSON.stringify(matchData), { ex: 300 }); // 5 min expiry
        
        // Notify both players
        await redis.set(`player_status:${waitingPlayer.uid}`, JSON.stringify({ status: 'matched', matchId, match: matchData }), { ex: 60 });
        await redis.set(`player_status:${uid}`, JSON.stringify({ status: 'matched', matchId, match: matchData }), { ex: 60 });
        
        return res.json({ status: 'matched', matchId, match: matchData });
      } else {
        // No one waiting, join queue
        // First, ensure we are not already in the queue
        await redis.lrem('matchmaking_queue', 0, uid);
        
        await redis.rpush('matchmaking_queue', uid);
        return res.json({ status: 'searching' });
      }
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: 'Matchmaking failed' });
    }
  });

  app.get('/api/matchmaking/status', async (req, res) => {
    const redis = getRedisClient();
    if (!redis) return res.status(500).json({ error: 'Redis not configured' });
    
    try {
      const uid = req.query.uid as string;
      const statusStr = await redis.get(`player_status:${uid}`);
      
      if (statusStr) {
        const status = typeof statusStr === 'string' ? JSON.parse(statusStr) : statusStr;
        return res.json(status);
      }
      return res.json({ status: 'none' });
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: 'Failed to get status' });
    }
  });

  app.post('/api/matchmaking/leave', async (req, res) => {
    const redis = getRedisClient();
    if (!redis) return res.status(500).json({ error: 'Redis not configured' });
    
    try {
      const { uid } = req.body;
      await redis.del(`player_status:${uid}`);
      await redis.del(`player_data:${uid}`);
      await redis.lrem('matchmaking_queue', 0, uid);
      
      res.json({ success: true });
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: 'Failed to leave' });
    }
  });
  // -----------------------------

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(__dirname, 'dist')));
    app.get('*', (req, res) => {
      res.sendFile(path.join(__dirname, 'dist', 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });

  const io = new Server(server, { cors: { origin: '*' } });

  // PvP Match Rooms
  const pvpMatches = new Map<string, { player1: string, player2: string }>();

  // Map of path -> Set of socket IDs
  const subscriptions = new Map<string, Set<{ socketId: string, listenerId: string }>>();

  const notifySubscribers = (path: string) => {
    // Notify exact path subscribers (document)
    const exactSubs = subscriptions.get(path);
    if (exactSubs) {
      const row = db.prepare('SELECT data FROM documents WHERE path = ?').get(path) as any;
      const data = row ? JSON.parse(row.data) : null;
      exactSubs.forEach(({ socketId, listenerId }) => {
        io.to(socketId).emit(`snapshot:${listenerId}`, data);
      });
    }

    // Notify collection subscribers (parent path)
    const parts = path.split('/');
    if (parts.length > 1) {
      const parentPath = parts.slice(0, -1).join('/');
      const parentSubs = subscriptions.get(parentPath);
      if (parentSubs) {
        const rows = db.prepare('SELECT path, data FROM documents WHERE path LIKE ? AND path NOT LIKE ?').all(`${parentPath}/%`, `${parentPath}/%/%`) as any[];
        const data = rows.map(r => ({ id: r.path.split('/').pop(), data: JSON.parse(r.data) }));
        parentSubs.forEach(({ socketId, listenerId }) => {
          io.to(socketId).emit(`snapshot:${listenerId}`, data);
        });
      }
    }
  };

  io.on('connection', (socket) => {
    socket.on('setDoc', ({ path, data }, callback) => {
      try {
        db.prepare('INSERT INTO documents (path, data) VALUES (?, ?) ON CONFLICT(path) DO UPDATE SET data = excluded.data').run(path, JSON.stringify(data));
        notifySubscribers(path);
        if (callback) callback({ success: true });
      } catch (err) {
        console.error(err);
      }
    });

    socket.on('getDoc', ({ path }, callback) => {
      try {
        const row = db.prepare('SELECT data FROM documents WHERE path = ?').get(path) as any;
        if (callback) callback(row ? JSON.parse(row.data) : null);
      } catch (err) {
        console.error(err);
      }
    });

    socket.on('updateDoc', ({ path, data }, callback) => {
      try {
        const row = db.prepare('SELECT data FROM documents WHERE path = ?').get(path) as any;
        if (row) {
          const currentData = JSON.parse(row.data);
          const newData = { ...currentData };
          
          for (const [key, value] of Object.entries(data)) {
            if (key.includes('.')) {
              const parts = key.split('.');
              let target = newData;
              for (let i = 0; i < parts.length - 1; i++) {
                if (!target[parts[i]]) target[parts[i]] = {};
                target = target[parts[i]];
              }
              const lastKey = parts[parts.length - 1];
              const val = value as any;
              if (val && val._type === 'deleteField') {
                delete target[lastKey];
              } else {
                target[lastKey] = val;
              }
            } else {
              const val = value as any;
              if (val && val._type === 'arrayUnion') {
                if (!Array.isArray(newData[key])) newData[key] = [];
                if (!newData[key].includes(val.value)) newData[key].push(val.value);
              } else if (val && val._type === 'arrayRemove') {
                if (Array.isArray(newData[key])) {
                  newData[key] = newData[key].filter((item: any) => item !== val.value);
                }
              } else if (val && val._type === 'deleteField') {
                delete newData[key];
              } else {
                newData[key] = val;
              }
            }
          }

          db.prepare('UPDATE documents SET data = ? WHERE path = ?').run(JSON.stringify(newData), path);
          notifySubscribers(path);
        }
        if (callback) callback({ success: true });
      } catch (err) {
        console.error(err);
      }
    });

    socket.on('getDocs', ({ path }, callback) => {
      try {
        const rows = db.prepare('SELECT path, data FROM documents WHERE path LIKE ? AND path NOT LIKE ?').all(`${path}/%`, `${path}/%/%`) as any[];
        if (callback) callback(rows.map(r => ({ id: r.path.split('/').pop(), data: JSON.parse(r.data) })));
      } catch (err) {
        console.error(err);
      }
    });

    socket.on('subscribe', ({ path, listenerId }) => {
      try {
        if (!subscriptions.has(path)) subscriptions.set(path, new Set());
        subscriptions.get(path)!.add({ socketId: socket.id, listenerId });
        
        const parts = path.split('/');
        if (parts.length % 2 === 0) {
          const row = db.prepare('SELECT data FROM documents WHERE path = ?').get(path) as any;
          socket.emit(`snapshot:${listenerId}`, row ? JSON.parse(row.data) : null);
        } else {
          const rows = db.prepare('SELECT path, data FROM documents WHERE path LIKE ? AND path NOT LIKE ?').all(`${path}/%`, `${path}/%/%`) as any[];
          const data = rows.map(r => ({ id: r.path.split('/').pop(), data: JSON.parse(r.data) }));
          socket.emit(`snapshot:${listenerId}`, data);
        }
      } catch (err) {
        console.error(err);
      }
    });

    socket.on('unsubscribe', ({ path, listenerId }) => {
      try {
        const subs = subscriptions.get(path);
        if (subs) {
          for (const sub of subs) {
            if (sub.listenerId === listenerId) {
              subs.delete(sub);
              break;
            }
          }
        }
      } catch (err) {
        console.error(err);
      }
    });

    // --- Real-time PvP Events ---
    socket.on('pvp:join', ({ matchId, uid }) => {
      socket.join(matchId);
      console.log(`User ${uid} joined PvP match ${matchId}`);
      
      if (!pvpMatches.has(matchId)) {
        pvpMatches.set(matchId, { player1: socket.id, player2: '' });
      } else {
        const match = pvpMatches.get(matchId)!;
        match.player2 = socket.id;
        // Notify both that match is ready to start real-time
        io.to(matchId).emit('pvp:ready');
      }
    });

    socket.on('pvp:move', ({ matchId, role, x, y, hp }) => {
      socket.to(matchId).emit('pvp:opponentMove', { role, x, y, hp });
    });

    socket.on('pvp:shoot', ({ matchId, x, y, angle, damage, pierceCount }) => {
      socket.to(matchId).emit('pvp:opponentShoot', { x, y, angle, damage, pierceCount });
    });

    socket.on('pvp:end', ({ matchId, winnerUid }) => {
      io.to(matchId).emit('pvp:matchEnded', { winnerUid });
      pvpMatches.delete(matchId);
    });

    socket.on('disconnect', () => {
      // Cleanup PvP matches if a player disconnects
      pvpMatches.forEach((match, matchId) => {
        if (match.player1 === socket.id || match.player2 === socket.id) {
          const opponentId = match.player1 === socket.id ? match.player2 : match.player1;
          io.to(opponentId).emit('pvp:opponentDisconnected');
          pvpMatches.delete(matchId);
        }
      });

      subscriptions.forEach((subs, path) => {
        for (const sub of subs) {
          if (sub.socketId === socket.id) {
            subs.delete(sub);
          }
        }
      });
    });
  });
}

startServer();

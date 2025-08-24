"use strict";

/**
 * Simple Fitness Tracker REST API using only Node core modules.
 * Endpoints:
 *   GET    /health                        -> API status
 *   GET    /api/fitness                   -> list (optional ?q=search)
 *   GET    /api/fitness/:id               -> get one
 *   POST   /api/fitness                   -> create { date, exercise, duration, calories }
 *   PUT    /api/fitness/:id               -> replace { date, exercise, duration, calories }
 *   PATCH  /api/fitness/:id               -> partial update
 *   DELETE /api/fitness/:id               -> delete
 */

const http = require("http");
const url = require("url");
const fs = require("fs").promises;
const path = require("path");
const { randomUUID } = require("crypto");

const PORT = process.env.PORT || 3000;
const DATA_FILE = path.join(__dirname, "data", "fitness.json");

// ---------- helpers ----------
async function readData() {
  try {
    const txt = await fs.readFile(DATA_FILE, "utf8");
    return JSON.parse(txt);
  } catch (err) {
    if (err.code === "ENOENT") {
      await saveData([]);
      return [];
    }
    throw err;
  }
}

async function saveData(data) {
  await fs.mkdir(path.dirname(DATA_FILE), { recursive: true });
  await fs.writeFile(DATA_FILE, JSON.stringify(data, null, 2));
}

function send(res, status, data, headers = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(body),
    ...headers,
  });
  res.end(body);
}

function notFound(res) {
  send(res, 404, { error: "Not found" });
}

function matchRoute(pathname, pattern) {
  const p = pattern.split("/").filter(Boolean);
  const a = pathname.split("/").filter(Boolean);
  if (p.length !== a.length) return null;
  const params = {};
  for (let i = 0; i < p.length; i++) {
    if (p[i].startsWith(":")) params[p[i].slice(1)] = decodeURIComponent(a[i]);
    else if (p[i] !== a[i]) return null;
  }
  return params;
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 1e6) {
        req.destroy();
        reject(new Error("Body too large"));
      }
    });
    req.on("end", () => {
      if (!body) return resolve(null);
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(new Error("Invalid JSON"));
      }
    });
    req.on("error", reject);
  });
}

// ---------- server ----------
const server = http.createServer(async (req, res) => {
  const { pathname, query } = url.parse(req.url, true);

  try {
    // Health check
    if (req.method === "GET" && pathname === "/health") {
      return send(res, 200, { status: "ok" });
    }

    // List all + search (search by exercise)
    if (req.method === "GET" && pathname === "/api/fitness") {
      const list = await readData();
      const q = (query.q || "").toLowerCase().trim();
      const filtered = q
        ? list.filter((w) => w.exercise.toLowerCase().includes(q))
        : list;
      return send(res, 200, filtered);
    }

    // Get one
    let params = matchRoute(pathname, "/api/fitness/:id");
    if (req.method === "GET" && params) {
      const list = await readData();
      const item = list.find((w) => w.id === params.id);
      return item ? send(res, 200, item) : notFound(res);
    }

    // Create
    if (req.method === "POST" && pathname === "/api/fitness") {
      const body = await parseBody(req).catch((err) =>
        send(res, 400, { error: err.message })
      );
      if (!body) return;

      const { date, exercise, duration, calories } = body;
      if (!exercise || typeof exercise !== "string" || !exercise.trim()) {
        return send(res, 400, { error: "exercise is required (string)" });
      }

      const list = await readData();
      const item = {
        id: randomUUID(),
        date: date ? String(date).trim() : null,
        exercise: exercise.trim(),
        duration: Number(duration) || 0,
        calories: Number(calories) || 0,
      };
      list.push(item);
      await saveData(list);
      return send(res, 201, item, { Location: `/api/fitness/${item.id}` });
    }

    // Update (PUT/PATCH)
    params = matchRoute(pathname, "/api/fitness/:id");
    if ((req.method === "PUT" || req.method === "PATCH") && params) {
      const body = await parseBody(req).catch((err) =>
        send(res, 400, { error: err.message })
      );
      if (!body) return;

      const list = await readData();
      const idx = list.findIndex((w) => w.id === params.id);
      if (idx === -1) return notFound(res);

      if (req.method === "PUT") {
        const { date, exercise, duration, calories } = body;
        if (!exercise || typeof exercise !== "string" || !exercise.trim()) {
          return send(res, 400, { error: "exercise is required (string)" });
        }
        list[idx] = {
          id: params.id,
          date: date ? String(date).trim() : null,
          exercise: exercise.trim(),
          duration: Number(duration) || 0,
          calories: Number(calories) || 0,
        };
      } else {
        // PATCH - partial update
        const obj = { ...list[idx] };
        if ("date" in body) obj.date = String(body.date).trim();
        if ("exercise" in body) {
          if (
            !body.exercise ||
            typeof body.exercise !== "string" ||
            !body.exercise.trim()
          ) {
            return send(res, 400, {
              error: "exercise (if provided) must be a non-empty string",
            });
          }
          obj.exercise = body.exercise.trim();
        }
        if ("duration" in body) obj.duration = Number(body.duration) || 0;
        if ("calories" in body) obj.calories = Number(body.calories) || 0;

        list[idx] = obj;
      }

      await saveData(list);
      return send(res, 200, list[idx]);
    }

    // Delete
    params = matchRoute(pathname, "/api/fitness/:id");
    if (req.method === "DELETE" && params) {
      const list = await readData();
      const idx = list.findIndex((w) => w.id === params.id);
      if (idx === -1) return notFound(res);
      const [removed] = list.splice(idx, 1);
      await saveData(list);
      return send(res, 200, removed);
    }

    // Fallback
    return notFound(res);
  } catch (err) {
    console.error(err);
    return send(res, 500, { error: "Internal server error" });
  }
});

server.listen(PORT, () => {
  console.log(`Fitness API listening on http://localhost:${PORT}`);
});

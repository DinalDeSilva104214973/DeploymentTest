/**
 * Task Tracker - Version 1.2 (Priority)
 * -------------------------------------
 * Builds on v1.1 (themes) + v1.0 (file-backed events).
 * New:
 *  - Priority tasks: created with { priority: true }.
 *  - Priority tasks must not have date/time; server enforces by blanking those fields.
 *  - Priority tasks always appear at the top of the Dashboard list.
 *
 * Storage: append-only JSON-lines in ./eventlist.txt
 *   Events: { type: "create" | "delete", ... }
 *   Create schema v1.2: { id, name, date, time, description, priority, createdAt }
 */

const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const EVENT_FILE = path.join(__dirname, 'eventlist.txt');

// Middleware: parse JSON bodies and serve static frontend files from /public
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Utility: generate a short unique id for tasks
function makeId() {
  const rand = Math.floor(Math.random() * 1e9).toString(36);
  return `t_${Date.now().toString(36)}_${rand}`;
}

// Ensure event storage file exists (simple file-backed append-only log)
function ensureEventFile() {
  if (!fs.existsSync(EVENT_FILE)) fs.writeFileSync(EVENT_FILE, '', { encoding: 'utf-8' });
}

// Append an event (create/delete) to the event log
function appendEvent(evtObj) {
  ensureEventFile();
  const line = JSON.stringify(evtObj) + '\\n';
  fs.appendFileSync(EVENT_FILE, line, { encoding: 'utf-8' });
}

// Read projection: rebuild current task list by replaying events
// - Skips malformed lines
// - Keeps latest state per task id (create sets, delete removes)
function readProjection() {
  ensureEventFile();
  const data = fs.readFileSync(EVENT_FILE, 'utf-8');
  const lines = data.split('\\n').filter(Boolean);
  const tasks = new Map();

  for (const line of lines) {
    try {
      const evt = JSON.parse(line);
      if (evt.type === 'create') {
        tasks.set(evt.id, {
          id: evt.id,
          name: evt.name,
          date: evt.date || '',
          time: evt.time || '',
          description: evt.description || '',
          priority: !!evt.priority, // default false for old events
          createdAt: evt.createdAt || new Date().toISOString()
        });
      } else if (evt.type === 'delete') {
        tasks.delete(evt.id);
      }
    } catch {
      // skip bad line
    }
  }
  return Array.from(tasks.values());
}

// API: GET /api/tasks
// Returns current tasks as reconstructed from the event log
app.get('/api/tasks', (req, res) => {
  try {
    const tasks = readProjection();
    res.json({ ok: true, tasks });
  } catch (e) {
    res.status(500).json({ ok: false, error: 'Failed to read tasks.' });
  }
});

/**
 * API: POST /api/tasks
 * Create task
 * Body: { name, date, time, description, priority }
 * - Server-side rule: if priority === true, date/time are blanked.
 * - Appends a "create" event to the event log.
 */
app.post('/api/tasks', (req, res) => {
  try {
    const { name, date, time, description, priority } = req.body || {};
    if (!name) return res.status(400).json({ ok: false, error: 'Name is required.' });
    const id = makeId();
    const isPriority = !!priority;

    const evt = {
      type: 'create',
      id,
      name: String(name).trim(),
      date: isPriority ? '' : (date ? String(date) : ''),
      time: isPriority ? '' : (time ? String(time) : ''),
      description: description ? String(description) : '',
      priority: isPriority,
      createdAt: new Date().toISOString()
    };
    // Persist the create event
    appendEvent(evt);
    res.status(201).json({ ok: true, id });
  } catch (e) {
    res.status(500).json({ ok: false, error: 'Failed to create task.' });
  }
});

/**
 * API: DELETE /api/tasks/:id
 * Soft-delete via appending a "delete" event to the event log
 * Projection logic will remove the task when read back.
 */
app.delete('/api/tasks/:id', (req, res) => {
  try {
    const id = req.params.id;
    if (!id) return res.status(400).json({ ok: false, error: 'Task ID required.' });
    appendEvent({ type: 'delete', id, deletedAt: new Date().toISOString() });
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ ok: false, error: 'Failed to delete task.' });
  }
});

// Server startup: begin listening for HTTP requests
app.listen(PORT, () => {
  console.log(`Task Tracker v1.2 listening on http://localhost:${PORT}`);
});

require('dotenv').config();
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const cors = require('cors');
const { v4: uuidv4 } = require('uuid');
const low = require('lowdb');
const FileSync = require('lowdb/adapters/FileSync');
const path = require('path');

const app = express();
const adapter = new FileSync(path.join(__dirname, 'db/db.json'));
const db = low(adapter);

// Initialize DB defaults
db.defaults({ users: [], conversations: [], messages: [] }).write();

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const JWT_SECRET = process.env.JWT_SECRET || 'fallback_secret_change_me';
const GROQ_API_KEY = process.env.GROQ_API_KEY;
const PORT = process.env.PORT || 3000;

// ─── Auth Middleware ────────────────────────────────────────────────────────
function authMiddleware(req, res, next) {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'No token provided' });
  }
  try {
    const token = auth.split(' ')[1];
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded;
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

// ─── Auth Routes ────────────────────────────────────────────────────────────
app.post('/api/signup', async (req, res) => {
  try {
    const { name, email, password } = req.body;
    if (!name || !email || !password)
      return res.status(400).json({ error: 'All fields are required' });

    const existing = db.get('users').find({ email }).value();
    if (existing)
      return res.status(409).json({ error: 'Email already registered' });

    const hashed = await bcrypt.hash(password, 10);
    const user = { id: uuidv4(), name, email, password: hashed, createdAt: Date.now() };
    db.get('users').push(user).write();

    const token = jwt.sign({ id: user.id, name: user.name, email: user.email }, JWT_SECRET, { expiresIn: '7d' });
    res.json({ token, user: { id: user.id, name: user.name, email: user.email } });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

app.post('/api/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password)
      return res.status(400).json({ error: 'Email and password required' });

    const user = db.get('users').find({ email }).value();
    if (!user)
      return res.status(401).json({ error: 'Invalid credentials' });

    const valid = await bcrypt.compare(password, user.password);
    if (!valid)
      return res.status(401).json({ error: 'Invalid credentials' });

    const token = jwt.sign({ id: user.id, name: user.name, email: user.email }, JWT_SECRET, { expiresIn: '7d' });
    res.json({ token, user: { id: user.id, name: user.name, email: user.email } });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ─── Conversation Routes ─────────────────────────────────────────────────────
app.get('/api/conversations', authMiddleware, (req, res) => {
  const convs = db.get('conversations')
    .filter({ userId: req.user.id })
    .sortBy('updatedAt')
    .reverse()
    .value();
  res.json(convs);
});

app.post('/api/conversations', authMiddleware, (req, res) => {
  const { title } = req.body;
  const conv = {
    id: uuidv4(),
    userId: req.user.id,
    title: title || 'New Conversation',
    createdAt: Date.now(),
    updatedAt: Date.now()
  };
  db.get('conversations').push(conv).write();
  res.json(conv);
});

app.delete('/api/conversations/:id', authMiddleware, (req, res) => {
  const conv = db.get('conversations').find({ id: req.params.id, userId: req.user.id }).value();
  if (!conv) return res.status(404).json({ error: 'Not found' });
  db.get('conversations').remove({ id: req.params.id }).write();
  db.get('messages').remove({ conversationId: req.params.id }).write();
  res.json({ success: true });
});

app.patch('/api/conversations/:id', authMiddleware, (req, res) => {
  const { title } = req.body;
  db.get('conversations')
    .find({ id: req.params.id, userId: req.user.id })
    .assign({ title, updatedAt: Date.now() })
    .write();
  res.json({ success: true });
});

// ─── Messages Routes ─────────────────────────────────────────────────────────
app.get('/api/conversations/:id/messages', authMiddleware, (req, res) => {
  const conv = db.get('conversations').find({ id: req.params.id, userId: req.user.id }).value();
  if (!conv) return res.status(404).json({ error: 'Not found' });
  const msgs = db.get('messages').filter({ conversationId: req.params.id }).sortBy('createdAt').value();
  res.json(msgs);
});

// ─── AI Chat Route ────────────────────────────────────────────────────────────
app.post('/api/chat', authMiddleware, async (req, res) => {
  const { message, conversationId } = req.body;
  if (!message) return res.status(400).json({ error: 'Message required' });

  let convId = conversationId;

  // Create conversation if new
  if (!convId) {
    const shortTitle = message.length > 50 ? message.substring(0, 47) + '...' : message;
    const conv = {
      id: uuidv4(),
      userId: req.user.id,
      title: shortTitle,
      createdAt: Date.now(),
      updatedAt: Date.now()
    };
    db.get('conversations').push(conv).write();
    convId = conv.id;
  } else {
    db.get('conversations').find({ id: convId, userId: req.user.id }).assign({ updatedAt: Date.now() }).write();
  }

  // Save user message
  const userMsg = {
    id: uuidv4(),
    conversationId: convId,
    role: 'user',
    content: message,
    createdAt: Date.now()
  };
  db.get('messages').push(userMsg).write();

  // Build history for context
  const history = db.get('messages')
    .filter({ conversationId: convId })
    .sortBy('createdAt')
    .value()
    .slice(-10)
    .map(m => ({ role: m.role, content: m.content }));

  // Call Groq API
  try {
    const groqRes = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${GROQ_API_KEY}`
      },
      body: JSON.stringify({
        model: 'llama-3.3-70b-versatile',
        messages: [
          {
            role: 'system',
            content: `You are an expert AI Study Assistant. Your job is to help students understand concepts clearly.

When answering:
1. Start with a simple, clear explanation (use plain language)
2. Break down complex ideas into digestible steps
3. Always provide 2-3 concrete, relatable examples
4. If relevant, include code examples in proper markdown code blocks with language tags
5. End with a quick summary or key takeaway
6. Use **bold** for key terms, \`inline code\` for technical terms
7. Use numbered lists and bullet points to organize information

Be encouraging, patient, and thorough. Make learning feel achievable and fun.`
          },
          ...history
        ],
        temperature: 0.7,
        max_tokens: 1500
      })
    });

    if (!groqRes.ok) {
      const err = await groqRes.text();
      throw new Error(`Groq API error: ${err}`);
    }

    const data = await groqRes.json();
    const aiContent = data.choices[0].message.content;

    // Save AI message
    const aiMsg = {
      id: uuidv4(),
      conversationId: convId,
      role: 'assistant',
      content: aiContent,
      createdAt: Date.now()
    };
    db.get('messages').push(aiMsg).write();

    res.json({ message: aiContent, conversationId: convId });
  } catch (err) {
    console.error('AI Error:', err.message);
    res.status(500).json({ error: 'Failed to get AI response: ' + err.message });
  }
});

// ─── Catch-all ──────────────────────────────────────────────────────────────
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`\n🎓 AI Study Assistant running at http://localhost:${PORT}\n`);
});


require('dotenv').config();
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const cors = require('cors');
const { v4: uuidv4 } = require('uuid');
const low = require('lowdb');
const FileSync = require('lowdb/adapters/FileSync');
const path = require('path');
const multer = require('multer');
const fs = require('fs');

const app = express();
const adapter = new FileSync(path.join(__dirname, 'db/db.json'));
const db = low(adapter);
db.defaults({ users: [], conversations: [], messages: [] }).write();

app.use(cors());
app.use(express.json({ limit: '20mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const JWT_SECRET = process.env.JWT_SECRET || 'fallback_secret_change_me';
const GROQ_API_KEY = process.env.GROQ_API_KEY;
const PORT = process.env.PORT || 3000;

// multer for file uploads (memory storage)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 } // 10MB
});

// ─── Auth Middleware ──────────────────────────────────
function authMiddleware(req, res, next) {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer '))
    return res.status(401).json({ error: 'No token provided' });
  try {
    const decoded = jwt.verify(auth.split(' ')[1], JWT_SECRET);
    req.user = decoded;
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

// ─── Groq Helper ─────────────────────────────────────
async function callGroq(messages, maxTokens = 2000) {
  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${GROQ_API_KEY}`
    },
    body: JSON.stringify({
      model: 'openai/gpt-oss-120b',
      messages,
      temperature: 0.7,
      max_tokens: maxTokens
    })
  });
  if (!res.ok) throw new Error(await res.text());
  const data = await res.json();
  return data.choices[0].message.content;
}

// ─── Auth Routes ─────────────────────────────────────
app.post('/api/signup', async (req, res) => {
  try {
    const { name, email, password } = req.body;
    if (!name || !email || !password)
      return res.status(400).json({ error: 'All fields are required' });
    if (db.get('users').find({ email }).value())
      return res.status(409).json({ error: 'Email already registered' });
    const hashed = await bcrypt.hash(password, 10);
    const user = { id: uuidv4(), name, email, password: hashed, createdAt: Date.now() };
    db.get('users').push(user).write();
    const token = jwt.sign({ id: user.id, name: user.name, email: user.email }, JWT_SECRET, { expiresIn: '7d' });
    res.json({ token, user: { id: user.id, name: user.name, email: user.email } });
  } catch { res.status(500).json({ error: 'Server error' }); }
});

app.post('/api/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password)
      return res.status(400).json({ error: 'Email and password required' });
    const user = db.get('users').find({ email }).value();
    if (!user || !(await bcrypt.compare(password, user.password)))
      return res.status(401).json({ error: 'Invalid credentials' });
    const token = jwt.sign({ id: user.id, name: user.name, email: user.email }, JWT_SECRET, { expiresIn: '7d' });
    res.json({ token, user: { id: user.id, name: user.name, email: user.email } });
  } catch { res.status(500).json({ error: 'Server error' }); }
});

// ─── Password Reset ───────────────────────────────────
app.post('/api/reset-password', async (req, res) => {
  try {
    const { email, name, newPassword } = req.body;
    if (!email || !name || !newPassword)
      return res.status(400).json({ error: 'All fields required' });
    const user = db.get('users').find({ email }).value();
    if (!user || user.name.toLowerCase() !== name.toLowerCase())
      return res.status(401).json({ error: 'Name and email do not match our records' });
    if (newPassword.length < 6)
      return res.status(400).json({ error: 'Password must be at least 6 characters' });
    const hashed = await bcrypt.hash(newPassword, 10);
    db.get('users').find({ email }).assign({ password: hashed }).write();
    res.json({ success: true });
  } catch { res.status(500).json({ error: 'Server error' }); }
});

// ─── File Upload + Extract ────────────────────────────
app.post('/api/upload', authMiddleware, upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

    const { mimetype, originalname, buffer } = req.file;
    let extractedText = '';
    let base64 = null;

    if (mimetype === 'application/pdf') {
      const pdfParse = require('pdf-parse');
      const data = await pdfParse(buffer);
      extractedText = data.text;
    } else if (mimetype === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
      const mammoth = require('mammoth');
      const result = await mammoth.extractRawText({ buffer });
      extractedText = result.value;
    } else if (mimetype === 'text/plain') {
      extractedText = buffer.toString('utf-8');
    } else if (mimetype.startsWith('image/')) {
      base64 = buffer.toString('base64');
      extractedText = '[IMAGE]';
    } else {
      return res.status(400).json({ error: 'Unsupported file type. Use PDF, DOCX, TXT, or images.' });
    }

    res.json({
      name: originalname,
      type: mimetype,
      extractedText: extractedText.substring(0, 8000),
      base64,
      size: buffer.length
    });
  } catch (err) {
    console.error('Upload error:', err);
    res.status(500).json({ error: 'Failed to process file: ' + err.message });
  }
});

// ─── Conversations ────────────────────────────────────
app.get('/api/conversations', authMiddleware, (req, res) => {
  const convs = db.get('conversations').filter({ userId: req.user.id }).sortBy('updatedAt').reverse().value();
  res.json(convs);
});

app.post('/api/conversations', authMiddleware, (req, res) => {
  const conv = { id: uuidv4(), userId: req.user.id, title: req.body.title || 'New Conversation', createdAt: Date.now(), updatedAt: Date.now() };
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
  db.get('conversations').find({ id: req.params.id, userId: req.user.id }).assign({ title: req.body.title, updatedAt: Date.now() }).write();
  res.json({ success: true });
});

app.get('/api/conversations/:id/messages', authMiddleware, (req, res) => {
  const conv = db.get('conversations').find({ id: req.params.id, userId: req.user.id }).value();
  if (!conv) return res.status(404).json({ error: 'Not found' });
  res.json(db.get('messages').filter({ conversationId: req.params.id }).sortBy('createdAt').value());
});

// ─── AI Chat ──────────────────────────────────────────
app.post('/api/chat', authMiddleware, async (req, res) => {
  const { message, conversationId, fileContext, fileName } = req.body;
  if (!message && !fileContext) return res.status(400).json({ error: 'Message required' });

  let convId = conversationId;
  const displayMessage = message || `Uploaded: ${fileName}`;

  if (!convId) {
    const title = displayMessage.length > 50 ? displayMessage.substring(0, 47) + '...' : displayMessage;
    const conv = { id: uuidv4(), userId: req.user.id, title, createdAt: Date.now(), updatedAt: Date.now() };
    db.get('conversations').push(conv).write();
    convId = conv.id;
  } else {
    db.get('conversations').find({ id: convId, userId: req.user.id }).assign({ updatedAt: Date.now() }).write();
  }

  // Build user message content
  let userContent = message || '';
  if (fileContext && fileContext !== '[IMAGE]') {
    userContent = `${message ? message + '\n\n' : ''}[File: ${fileName}]\n\n${fileContext}`;
  }

  db.get('messages').push({ id: uuidv4(), conversationId: convId, role: 'user', content: displayMessage, createdAt: Date.now() }).write();

  const history = db.get('messages').filter({ conversationId: convId }).sortBy('createdAt').value().slice(-10).map(m => ({ role: m.role, content: m.content }));
  // Replace last user message with full context
  if (history.length > 0) history[history.length - 1].content = userContent || displayMessage;

  try {
    const aiContent = await callGroq([
      {
        role: 'system',
        content: `You are an expert AI Study Assistant. Help students understand concepts clearly.

When answering:
1. Start with a simple, clear explanation
2. Break complex ideas into digestible steps  
3. Provide 2-3 concrete examples
4. Use code blocks with language tags when relevant
5. Use **bold** for key terms, \`inline code\` for technical terms
6. End with a key takeaway

When a file is shared, analyze its content thoroughly and answer questions about it.

DOCUMENT GENERATION: If asked to generate a PDF or Word document, respond with your content in this exact format:
---GENERATE_DOCUMENT---
TYPE: pdf or docx
TITLE: Document title here
CONTENT:
[Your full document content in markdown here]
---END_DOCUMENT---

Be encouraging, patient, and thorough.`
      },
      ...history
    ]);

    db.get('messages').push({ id: uuidv4(), conversationId: convId, role: 'assistant', content: aiContent, createdAt: Date.now() }).write();
    res.json({ message: aiContent, conversationId: convId });
  } catch (err) {
    console.error('AI Error:', err.message);
    res.status(500).json({ error: 'Failed to get AI response: ' + err.message });
  }
});

// ─── Flashcard / Quiz Generator ───────────────────────
app.post('/api/generate-flashcards', authMiddleware, async (req, res) => {
  const { text, fileName } = req.body;
  if (!text) return res.status(400).json({ error: 'Text content required' });

  try {
    const content = await callGroq([
      {
        role: 'system',
        content: 'You are a study assistant that creates flashcards. Always respond with valid JSON only, no markdown, no explanation.'
      },
      {
        role: 'user',
        content: `Create 10 flashcards from this content. Return ONLY a JSON array like:
[{"question": "...", "answer": "..."}, ...]

Content from "${fileName}":
${text.substring(0, 6000)}`
      }
    ], 2000);

    const clean = content.replace(/```json|```/g, '').trim();
    const flashcards = JSON.parse(clean);
    res.json({ flashcards });
  } catch (err) {
    res.status(500).json({ error: 'Failed to generate flashcards: ' + err.message });
  }
});

app.post('/api/generate-quiz', authMiddleware, async (req, res) => {
  const { text, fileName } = req.body;
  if (!text) return res.status(400).json({ error: 'Text content required' });

  try {
    const content = await callGroq([
      {
        role: 'system',
        content: 'You are a study assistant that creates quizzes. Always respond with valid JSON only, no markdown, no explanation.'
      },
      {
        role: 'user',
        content: `Create 8 multiple choice quiz questions from this content. Return ONLY a JSON array like:
[{"question": "...", "options": ["A", "B", "C", "D"], "correct": 0, "explanation": "..."}]
where "correct" is the index (0-3) of the correct answer.

Content from "${fileName}":
${text.substring(0, 6000)}`
      }
    ], 2000);

    const clean = content.replace(/```json|```/g, '').trim();
    const questions = JSON.parse(clean);
    res.json({ questions });
  } catch (err) {
    res.status(500).json({ error: 'Failed to generate quiz: ' + err.message });
  }
});

// ─── Catch-all ────────────────────────────────────────
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`\n🎓 AI Study Assistant running at http://localhost:${PORT}\n`);
});

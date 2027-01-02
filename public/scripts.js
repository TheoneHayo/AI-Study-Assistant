// scripts.js — main chat application logic

const API = '';

// ─── Auth Guard ──────────────────────────────────────
const token = localStorage.getItem('sa_token');
const userRaw = localStorage.getItem('sa_user');
if (!token || !userRaw) {
  window.location.href = '/login.html';
  throw new Error('Not authenticated');
}
const currentUser = JSON.parse(userRaw);

// ─── State ────────────────────────────────────────────
let activeConversationId = null;
let isTyping = false;
let allConversations = [];
let pendingFile = null; // { name, type, extractedText, base64 }

// ─── DOM refs ─────────────────────────────────────────
const messagesContainer = document.getElementById('messages');
const messageInput = document.getElementById('messageInput');
const sendBtn = document.getElementById('sendBtn');
const conversationsList = document.getElementById('conversationsList');
const chatTitle = document.getElementById('chatTitle');
const userNameEl = document.getElementById('userName');
const userEmailEl = document.getElementById('userEmail');
const userAvatarEl = document.getElementById('userAvatar');
const welcomeScreen = document.getElementById('welcomeScreen');
const fileInput = document.getElementById('fileInput');
const filePreviewBar = document.getElementById('filePreviewBar');
const filePreviewName = document.getElementById('filePreviewName');

// ─── Init ─────────────────────────────────────────────
function init() {
  userNameEl.textContent = currentUser.name;
  userEmailEl.textContent = currentUser.email;
  userAvatarEl.textContent = currentUser.name.charAt(0).toUpperCase();
  loadConversations();
}

// ─── API Helper ───────────────────────────────────────
async function apiFetch(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`,
      ...options.headers
    }
  });
  if (res.status === 401) {
    localStorage.clear();
    window.location.href = '/login.html';
    return;
  }
  return res;
}

// ─── Modal System ─────────────────────────────────────
function showModal({ title, message, tip, confirmText, cancelText, confirmDanger, onConfirm, customContent }) {
  const existing = document.getElementById('customModal');
  if (existing) existing.remove();

  const modal = document.createElement('div');
  modal.id = 'customModal';
  modal.className = 'modal-overlay';
  modal.innerHTML = `
    <div class="modal-box">
      <h3 class="modal-title">${title}</h3>
      ${message ? `<p class="modal-message">${message}</p>` : ''}
      ${tip ? `<div class="modal-tip">💡 <strong>Tip:</strong> ${tip}</div>` : ''}
      ${customContent || ''}
      <div class="modal-actions">
        ${cancelText ? `<button class="modal-btn modal-cancel" onclick="closeModal()">${cancelText}</button>` : ''}
        ${confirmText ? `<button class="modal-btn ${confirmDanger ? 'modal-danger' : 'modal-confirm'}" id="modalConfirmBtn">${confirmText}</button>` : ''}
      </div>
    </div>
  `;

  document.body.appendChild(modal);
  requestAnimationFrame(() => modal.classList.add('show'));

  if (onConfirm) {
    document.getElementById('modalConfirmBtn')?.addEventListener('click', () => {
      onConfirm();
      closeModal();
    });
  }

  modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });
}

function closeModal() {
  const modal = document.getElementById('customModal');
  if (!modal) return;
  modal.classList.remove('show');
  setTimeout(() => modal.remove(), 200);
}

// ─── Conversations ────────────────────────────────────
async function loadConversations() {
  try {
    const res = await apiFetch('/api/conversations');
    allConversations = await res.json();
    renderConversations();
  } catch (err) { console.error('Failed to load conversations:', err); }
}

function renderConversations() {
  conversationsList.innerHTML = '';
  if (allConversations.length === 0) {
    conversationsList.innerHTML = `<div class="empty-convs"><div class="empty-icon">💬</div>No conversations yet.<br>Start asking a question!</div>`;
    return;
  }
  const label = document.createElement('div');
  label.className = 'conv-section-label';
  label.textContent = 'Recent';
  conversationsList.appendChild(label);

  allConversations.forEach(conv => {
    const item = document.createElement('div');
    item.className = 'conv-item' + (conv.id === activeConversationId ? ' active' : '');
    item.dataset.id = conv.id;
    item.innerHTML = `
      <span class="conv-icon">📖</span>
      <span class="conv-title" title="${escapeHtml(conv.title)}">${escapeHtml(conv.title)}</span>
      <button class="conv-delete" title="Delete" onclick="deleteConversation('${conv.id}', event)">✕</button>
    `;
    item.addEventListener('click', (e) => { if (!e.target.classList.contains('conv-delete')) loadConversation(conv.id); });
    conversationsList.appendChild(item);
  });
}

async function loadConversation(id) {
  activeConversationId = id;
  const conv = allConversations.find(c => c.id === id);
  chatTitle.textContent = conv ? conv.title : 'Conversation';
  document.querySelectorAll('.conv-item').forEach(el => el.classList.toggle('active', el.dataset.id === id));
  messagesContainer.innerHTML = '';
  welcomeScreen.classList.add('hidden');

  try {
    const res = await apiFetch(`/api/conversations/${id}/messages`);
    const messages = await res.json();
    if (messages.length === 0) { showWelcomeScreen(); return; }
    messages.forEach(msg => appendMessage(msg.role, msg.content, new Date(msg.createdAt)));
    scrollToBottom();
  } catch (err) { console.error('Failed to load messages:', err); }
}

async function deleteConversation(id, event) {
  event.stopPropagation();
  showModal({
    title: 'Delete Conversation',
    message: 'Are you sure you want to delete this conversation? This cannot be undone.',
    confirmText: 'Delete',
    cancelText: 'Cancel',
    confirmDanger: true,
    onConfirm: async () => {
      await apiFetch(`/api/conversations/${id}`, { method: 'DELETE' });
      allConversations = allConversations.filter(c => c.id !== id);
      if (activeConversationId === id) {
        activeConversationId = null;
        chatTitle.textContent = 'Study Assistant';
        messagesContainer.innerHTML = '';
        showWelcomeScreen();
      }
      renderConversations();
    }
  });
}

function startNewChat() {
  activeConversationId = null;
  chatTitle.textContent = 'Study Assistant';
  messagesContainer.innerHTML = '';
  pendingFile = null;
  filePreviewBar.classList.add('hidden');
  showWelcomeScreen();
  document.querySelectorAll('.conv-item').forEach(el => el.classList.remove('active'));
  messageInput.focus();
  const sidebar = document.querySelector('.sidebar');
  if (window.innerWidth <= 768) sidebar.classList.remove('open');
}

function showWelcomeScreen() { welcomeScreen.classList.remove('hidden'); }

// ─── File Upload ──────────────────────────────────────
fileInput.addEventListener('change', async () => {
  const file = fileInput.files[0];
  if (!file) return;

  const allowed = ['application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'text/plain', 'image/jpeg', 'image/png', 'image/gif', 'image/webp'];

  if (!allowed.includes(file.type)) {
    showModal({ title: 'Unsupported File', message: 'Please upload a PDF, DOCX, TXT, or image file.', cancelText: 'OK' });
    return;
  }

  filePreviewName.textContent = `⏳ Processing ${file.name}...`;
  filePreviewBar.classList.remove('hidden');

  const formData = new FormData();
  formData.append('file', file);

  try {
    const res = await fetch('/api/upload', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token}` },
      body: formData
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);

    pendingFile = data;
    filePreviewName.textContent = `📎 ${data.name}`;

    // Show flashcard/quiz options if text file
    if (data.extractedText && data.extractedText !== '[IMAGE]') {
      showFileOptions(data);
    }
  } catch (err) {
    filePreviewName.textContent = `❌ Failed to process file`;
    showModal({ title: 'Upload Error', message: err.message, cancelText: 'OK' });
    pendingFile = null;
  }

  fileInput.value = '';
});

function showFileOptions(fileData) {
  showModal({
    title: `📎 ${fileData.name}`,
    message: 'File uploaded successfully! What would you like to do with it?',
    customContent: `
      <div class="file-options">
        <button class="file-opt-btn" onclick="closeModal(); messageInput.focus();">
          💬 Ask questions about it
        </button>
        <button class="file-opt-btn" onclick="closeModal(); generateFlashcards();">
          🃏 Generate Flashcards
        </button>
        <button class="file-opt-btn" onclick="closeModal(); generateQuiz();">
          📝 Generate Quiz
        </button>
      </div>
    `,
    cancelText: 'Close'
  });
}

function clearFile() {
  pendingFile = null;
  filePreviewBar.classList.add('hidden');
  fileInput.value = '';
}

// ─── Flashcards ───────────────────────────────────────
async function generateFlashcards() {
  if (!pendingFile || !pendingFile.extractedText) {
    showModal({ title: 'No File', message: 'Please upload a document first.', cancelText: 'OK' });
    return;
  }

  showModal({ title: '⏳ Generating...', message: 'Creating flashcards from your document. Please wait...' });

  try {
    const res = await apiFetch('/api/generate-flashcards', {
      method: 'POST',
      body: JSON.stringify({ text: pendingFile.extractedText, fileName: pendingFile.name })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    closeModal();
    showFlashcardsModal(data.flashcards, pendingFile.name);
  } catch (err) {
    closeModal();
    showModal({ title: 'Error', message: 'Failed to generate flashcards: ' + err.message, cancelText: 'OK' });
  }
}

function showFlashcardsModal(flashcards, fileName) {
  let current = 0;
  let flipped = false;

  function renderCard() {
    const card = flashcards[current];
    const el = document.getElementById('flashcard');
    const front = document.getElementById('fcFront');
    const back = document.getElementById('fcBack');
    const counter = document.getElementById('fcCounter');
    if (!el) return;
    flipped = false;
    el.classList.remove('flipped');
    front.textContent = card.question;
    back.textContent = card.answer;
    counter.textContent = `${current + 1} / ${flashcards.length}`;
  }

  showModal({
    title: `🃏 Flashcards — ${fileName}`,
    customContent: `
      <div class="flashcard-wrap">
        <div class="flashcard" id="flashcard" onclick="document.getElementById('flashcard').classList.toggle('flipped')">
          <div class="fc-face fc-front" id="fcFront">${flashcards[0].question}</div>
          <div class="fc-face fc-back" id="fcBack">${flashcards[0].answer}</div>
        </div>
        <p class="fc-hint">Click card to flip</p>
        <div class="fc-nav">
          <button class="modal-btn modal-cancel" onclick="
            if(window._fcIdx > 0){ window._fcIdx--; document.getElementById('flashcard').classList.remove('flipped');
            setTimeout(()=>{document.getElementById('fcFront').textContent=window._fcCards[window._fcIdx].question;
            document.getElementById('fcBack').textContent=window._fcCards[window._fcIdx].answer;
            document.getElementById('fcCounter').textContent=(window._fcIdx+1)+' / '+window._fcCards.length;},50);}
          ">← Prev</button>
          <span id="fcCounter">1 / ${flashcards.length}</span>
          <button class="modal-btn modal-confirm" onclick="
            if(window._fcIdx < window._fcCards.length-1){ window._fcIdx++; document.getElementById('flashcard').classList.remove('flipped');
            setTimeout(()=>{document.getElementById('fcFront').textContent=window._fcCards[window._fcIdx].question;
            document.getElementById('fcBack').textContent=window._fcCards[window._fcIdx].answer;
            document.getElementById('fcCounter').textContent=(window._fcIdx+1)+' / '+window._fcCards.length;},50);}
          ">Next →</button>
        </div>
      </div>
    `,
    cancelText: 'Close'
  });

  window._fcCards = flashcards;
  window._fcIdx = 0;
}

// ─── Quiz ─────────────────────────────────────────────
async function generateQuiz() {
  if (!pendingFile || !pendingFile.extractedText) {
    showModal({ title: 'No File', message: 'Please upload a document first.', cancelText: 'OK' });
    return;
  }

  showModal({ title: '⏳ Generating...', message: 'Creating quiz questions from your document. Please wait...' });

  try {
    const res = await apiFetch('/api/generate-quiz', {
      method: 'POST',
      body: JSON.stringify({ text: pendingFile.extractedText, fileName: pendingFile.name })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    closeModal();
    showQuizModal(data.questions, pendingFile.name);
  } catch (err) {
    closeModal();
    showModal({ title: 'Error', message: 'Failed to generate quiz: ' + err.message, cancelText: 'OK' });
  }
}

function showQuizModal(questions, fileName) {
  window._quizData = { questions, current: 0, score: 0, answered: [] };

  function renderQuestion() {
    const { questions, current } = window._quizData;
    const q = questions[current];
    const optionsHtml = q.options.map((opt, i) => `
      <button class="quiz-option" data-idx="${i}" onclick="answerQuiz(${i})">${opt}</button>
    `).join('');

    const container = document.getElementById('quizContainer');
    if (!container) return;
    container.innerHTML = `
      <div class="quiz-progress">${current + 1} / ${questions.length}</div>
      <p class="quiz-question">${q.question}</p>
      <div class="quiz-options">${optionsHtml}</div>
      <div class="quiz-feedback" id="quizFeedback"></div>
    `;
  }

  showModal({
    title: `📝 Quiz — ${fileName}`,
    customContent: `<div id="quizContainer"></div>`,
    cancelText: 'Close'
  });

  setTimeout(renderQuestion, 50);
}

window.answerQuiz = function(idx) {
  const { questions, current } = window._quizData;
  const q = questions[current];
  const options = document.querySelectorAll('.quiz-option');
  const feedback = document.getElementById('quizFeedback');

  options.forEach(btn => btn.disabled = true);
  options[q.correct].classList.add('correct');
  if (idx !== q.correct) options[idx].classList.add('wrong');

  const isCorrect = idx === q.correct;
  if (isCorrect) window._quizData.score++;
  window._quizData.answered.push(isCorrect);

  feedback.innerHTML = `
    <div class="${isCorrect ? 'feedback-correct' : 'feedback-wrong'}">
      ${isCorrect ? '✅ Correct!' : '❌ Wrong!'} ${q.explanation}
    </div>
    <button class="modal-btn modal-confirm" style="margin-top:12px" onclick="nextQuizQuestion()">
      ${current + 1 < questions.length ? 'Next Question →' : 'See Results'}
    </button>
  `;
};

window.nextQuizQuestion = function() {
  const d = window._quizData;
  d.current++;
  if (d.current >= d.questions.length) {
    const pct = Math.round((d.score / d.questions.length) * 100);
    const container = document.getElementById('quizContainer');
    container.innerHTML = `
      <div class="quiz-result">
        <div class="quiz-score">${pct}%</div>
        <p>${d.score} / ${d.questions.length} correct</p>
        <p>${pct >= 80 ? '🎉 Excellent work!' : pct >= 60 ? '👍 Good job! Keep studying.' : '📚 Keep practicing!'}</p>
        <button class="modal-btn modal-confirm" onclick="retakeQuiz()">Retake Quiz</button>
      </div>
    `;
  } else {
    const { questions, current } = d;
    const q = questions[current];
    const container = document.getElementById('quizContainer');
    container.innerHTML = `
      <div class="quiz-progress">${current + 1} / ${questions.length}</div>
      <p class="quiz-question">${q.question}</p>
      <div class="quiz-options">${q.options.map((opt, i) => `<button class="quiz-option" data-idx="${i}" onclick="answerQuiz(${i})">${opt}</button>`).join('')}</div>
      <div class="quiz-feedback" id="quizFeedback"></div>
    `;
  }
};

window.retakeQuiz = function() {
  window._quizData.current = 0;
  window._quizData.score = 0;
  window._quizData.answered = [];
  const { questions } = window._quizData;
  const q = questions[0];
  const container = document.getElementById('quizContainer');
  container.innerHTML = `
    <div class="quiz-progress">1 / ${questions.length}</div>
    <p class="quiz-question">${q.question}</p>
    <div class="quiz-options">${q.options.map((opt, i) => `<button class="quiz-option" data-idx="${i}" onclick="answerQuiz(${i})">${opt}</button>`).join('')}</div>
    <div class="quiz-feedback" id="quizFeedback"></div>
  `;
};

// ─── Sending Messages ─────────────────────────────────
async function sendMessage() {
  const text = messageInput.value.trim();
  if ((!text && !pendingFile) || isTyping) return;

  welcomeScreen.classList.add('hidden');
  messageInput.value = '';
  messageInput.style.height = 'auto';

  const displayText = text || (pendingFile ? `Analyze this file: ${pendingFile.name}` : '');
  appendMessage('user', displayText);
  scrollToBottom();

  const fileContext = pendingFile?.extractedText || null;
  const fileBase64 = pendingFile?.base64 || null;
  const fileName = pendingFile?.name || null;
  const fileType = pendingFile?.type || null;

  pendingFile = null;
  filePreviewBar.classList.add('hidden');

  const typingEl = showTypingIndicator();
  isTyping = true;
  sendBtn.disabled = true;

  try {
    let body = { message: text, conversationId: activeConversationId };
    if (fileContext) { body.fileContext = fileContext; body.fileName = fileName; }

    const res = await apiFetch('/api/chat', { method: 'POST', body: JSON.stringify(body) });
    const data = await res.json();
    removeTypingIndicator(typingEl);

    if (!res.ok) throw new Error(data.error || 'Failed');

    if (!activeConversationId) {
      activeConversationId = data.conversationId;
      await loadConversations();
      setTimeout(() => {
        document.querySelectorAll('.conv-item').forEach(el => {
          el.classList.toggle('active', el.dataset.id === activeConversationId);
        });
      }, 100);
      const conv = allConversations.find(c => c.id === data.conversationId);
      if (conv) chatTitle.textContent = conv.title;
    }

    // Check if AI wants to generate a document
    if (data.message.includes('---GENERATE_DOCUMENT---')) {
      handleDocumentGeneration(data.message);
    } else {
      appendMessage('assistant', data.message);
    }
    scrollToBottom();
  } catch (err) {
    removeTypingIndicator(typingEl);
    appendMessage('assistant', `⚠️ **Error:** ${err.message}`);
    scrollToBottom();
  } finally {
    isTyping = false;
    sendBtn.disabled = false;
    messageInput.focus();
  }
}

// ─── Document Generation ──────────────────────────────
function handleDocumentGeneration(rawMessage) {
  try {
    const match = rawMessage.match(/---GENERATE_DOCUMENT---([\s\S]*?)---END_DOCUMENT---/);
    if (!match) { appendMessage('assistant', rawMessage); return; }

    const block = match[1];
    const typeMatch = block.match(/TYPE:\s*(pdf|docx)/i);
    const titleMatch = block.match(/TITLE:\s*(.+)/);
    const contentMatch = block.match(/CONTENT:\n([\s\S]+)/);

    const docType = typeMatch ? typeMatch[1].toLowerCase() : 'pdf';
    const docTitle = titleMatch ? titleMatch[1].trim() : 'Document';
    const docContent = contentMatch ? contentMatch[1].trim() : block;

    // Show preview message with download button
    const previewMsg = `📄 I've prepared **${docTitle}** for you. Click the button below to download it as a ${docType.toUpperCase()} file.`;
    const msgDiv = appendMessage('assistant', previewMsg);

    const dlBtn = document.createElement('button');
    dlBtn.className = 'btn-download-doc';
    dlBtn.textContent = `⬇️ Download ${docTitle}.${docType}`;
    dlBtn.onclick = () => downloadDocument(docContent, docTitle, docType);
    msgDiv.querySelector('.msg-bubble').appendChild(dlBtn);

  } catch (e) {
    appendMessage('assistant', rawMessage);
  }
}

function downloadDocument(content, title, type) {
  if (type === 'pdf') {
    // Generate simple PDF using browser print
    const win = window.open('', '_blank');
    win.document.write(`
      <!DOCTYPE html><html><head>
      <title>${title}</title>
      <style>
        body { font-family: Georgia, serif; max-width: 800px; margin: 40px auto; padding: 20px; line-height: 1.7; color: #222; }
        h1 { color: #1a1a2e; border-bottom: 2px solid #7c6af7; padding-bottom: 10px; }
        h2 { color: #2d2d5e; } h3 { color: #3d3d6e; }
        code { background: #f4f4f8; padding: 2px 6px; border-radius: 4px; font-family: monospace; }
        pre { background: #f4f4f8; padding: 16px; border-radius: 8px; overflow-x: auto; }
        strong { color: #4a4a8e; }
      </style>
      </head><body>
      <h1>${title}</h1>
      ${markdownToHtml(content)}
      </body></html>
    `);
    win.document.close();
    setTimeout(() => win.print(), 500);
  } else {
    // DOCX — download as plain text with .txt (proper DOCX needs server-side)
    const blob = new Blob([`${title}\n${'='.repeat(title.length)}\n\n${content}`], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `${title}.txt`;
    a.click(); URL.revokeObjectURL(url);
  }
}

function markdownToHtml(md) {
  return md
    .replace(/^### (.+)$/gm, '<h3>$1</h3>')
    .replace(/^## (.+)$/gm, '<h2>$1</h2>')
    .replace(/^# (.+)$/gm, '<h1>$1</h1>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/^- (.+)$/gm, '<li>$1</li>')
    .replace(/(<li>.*<\/li>\n?)+/g, m => `<ul>${m}</ul>`)
    .replace(/\n\n/g, '</p><p>')
    .replace(/^(?!<[hul])/gm, '')
    .split('\n').filter(l => l.trim()).join('\n');
}

// ─── Share Conversation ───────────────────────────────
async function shareConversation() {
  if (!activeConversationId) {
    showModal({ title: 'No Conversation', message: 'Open a conversation first to share it.', cancelText: 'OK' });
    return;
  }

  try {
    const res = await apiFetch(`/api/conversations/${activeConversationId}/messages`);
    const messages = await res.json();
    const conv = allConversations.find(c => c.id === activeConversationId);

    const text = [`📚 ${conv?.title || 'Study Conversation'}\n${'─'.repeat(40)}\n`,
      ...messages.map(m => `${m.role === 'user' ? '👤 You' : '🎓 StudyAI'}:\n${m.content}`)
    ].join('\n\n');

    await navigator.clipboard.writeText(text);
    showModal({
      title: '✅ Copied!',
      message: 'The full conversation has been copied to your clipboard. You can paste it anywhere.',
      cancelText: 'Done'
    });
  } catch (err) {
    showModal({ title: 'Error', message: 'Could not copy conversation.', cancelText: 'OK' });
  }
}

// ─── Message Rendering ────────────────────────────────
function appendMessage(role, content, time = new Date()) {
  const div = document.createElement('div');
  div.className = `message ${role}`;
  const avatar = role === 'assistant' ? '🎓' : currentUser.name.charAt(0).toUpperCase();
  const timeStr = formatTime(time);

  div.innerHTML = `
    <div class="msg-avatar">${avatar}</div>
    <div class="msg-content">
      <div class="msg-bubble">${role === 'assistant' ? renderMarkdown(content) : escapeHtml(content)}</div>
      ${role === 'assistant' ? `
        <div class="msg-actions">
          <button class="msg-action-btn" onclick="copyMessage(this)" title="Copy response">📋 Copy</button>
        </div>
      ` : ''}
      <div class="msg-time">${timeStr}</div>
    </div>
  `;

  div.querySelectorAll('pre').forEach(pre => {
    const btn = pre.querySelector('.btn-copy');
    if (btn) {
      btn.addEventListener('click', () => {
        navigator.clipboard.writeText(pre.querySelector('code').textContent).then(() => {
          btn.textContent = '✓ Copied';
          setTimeout(() => btn.textContent = 'Copy', 2000);
        });
      });
    }
  });

  messagesContainer.appendChild(div);
  return div;
}

function copyMessage(btn) {
  const bubble = btn.closest('.msg-content').querySelector('.msg-bubble');
  navigator.clipboard.writeText(bubble.innerText).then(() => {
    btn.textContent = '✅ Copied!';
    setTimeout(() => btn.textContent = '📋 Copy', 2000);
  });
}

// ─── Typing Indicator ─────────────────────────────────
function showTypingIndicator() {
  const div = document.createElement('div');
  div.className = 'message assistant typing-indicator';
  div.innerHTML = `
    <div class="msg-avatar">🎓</div>
    <div class="msg-content">
      <div class="msg-bubble"><div class="typing-dots"><span></span><span></span><span></span></div></div>
    </div>
  `;
  messagesContainer.appendChild(div);
  scrollToBottom();
  return div;
}

function removeTypingIndicator(el) { if (el?.parentNode) el.remove(); }

// ─── Markdown Renderer ────────────────────────────────
function renderMarkdown(text) {
  let html = escapeHtml(text);
  html = html.replace(/```(\w+)?\n?([\s\S]*?)```/g, (_, lang, code) => {
    const language = lang || 'code';
    return `<pre><div class="code-header"><span class="code-lang">${language}</span><button class="btn-copy">Copy</button></div><code>${code.trim()}</code></pre>`;
  });
  html = html.replace(/`([^`]+)`/g, '<code>$1</code>');
  html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/\*(.+?)\*/g, '<em>$1</em>');
  html = html.replace(/^&gt; (.+)$/gm, '<blockquote>$1</blockquote>');
  html = html.replace(/^### (.+)$/gm, '<h3>$1</h3>');
  html = html.replace(/^## (.+)$/gm, '<h2>$1</h2>');
  html = html.replace(/^# (.+)$/gm, '<h1>$1</h1>');
  html = html.replace(/^[\-\*] (.+)$/gm, '<li>$1</li>');
  html = html.replace(/(<li>.*<\/li>(\n|$))+/g, m => `<ul>${m}</ul>`);
  html = html.replace(/^\d+\. (.+)$/gm, '<li>$1</li>');
  html = html.replace(/^---$/gm, '<hr>');
  html = html.split(/\n\n+/).map(block => {
    if (block.startsWith('<') || block.trim() === '') return block;
    return `<p>${block.replace(/\n/g, '<br>')}</p>`;
  }).join('\n');
  return html;
}

// ─── Helpers ──────────────────────────────────────────
function escapeHtml(str) {
  const div = document.createElement('div');
  div.appendChild(document.createTextNode(str));
  return div.innerHTML;
}

function formatTime(date) {
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function scrollToBottom() {
  setTimeout(() => { messagesContainer.scrollTop = messagesContainer.scrollHeight; }, 50);
}

function logout() {
  showModal({
    title: 'Sign Out',
    message: 'Are you sure you want to sign out?',
    confirmText: 'Sign Out',
    cancelText: 'Cancel',
    onConfirm: () => { localStorage.clear(); window.location.href = '/login.html'; }
  });
}

// ─── Input auto-resize + Enter to send ────────────────
messageInput.addEventListener('input', function () {
  this.style.height = 'auto';
  this.style.height = Math.min(this.scrollHeight, 120) + 'px';
});

messageInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); }
});

// ─── Suggestion chips ─────────────────────────────────
document.querySelectorAll('.chip').forEach(chip => {
  chip.addEventListener('click', () => {
    messageInput.value = chip.dataset.prompt || chip.textContent.trim();
    messageInput.dispatchEvent(new Event('input'));
    messageInput.focus();
  });
});

// ─── Sidebar toggle ───────────────────────────────────
const sidebar = document.querySelector('.sidebar');
const sidebarToggle = document.getElementById('sidebarToggle');
if (sidebarToggle) {
  sidebarToggle.addEventListener('click', () => sidebar.classList.toggle('open'));
}
document.addEventListener('click', (e) => {
  if (window.innerWidth <= 768 && sidebar.classList.contains('open')) {
    if (!sidebar.contains(e.target) && e.target !== sidebarToggle) sidebar.classList.remove('open');
  }
});

init();

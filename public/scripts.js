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

// ─── Conversations ────────────────────────────────────
async function loadConversations() {
  try {
    const res = await apiFetch('/api/conversations');
    allConversations = await res.json();
    renderConversations();
  } catch (err) {
    console.error('Failed to load conversations:', err);
  }
}

function renderConversations() {
  conversationsList.innerHTML = '';

  if (allConversations.length === 0) {
    conversationsList.innerHTML = `
      <div class="empty-convs">
        <div class="empty-icon">💬</div>
        No conversations yet.<br>Start asking a question!
      </div>`;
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
    item.addEventListener('click', (e) => {
      if (e.target.classList.contains('conv-delete')) return;
      loadConversation(conv.id);
    });
    conversationsList.appendChild(item);
  });
}

async function loadConversation(id) {
  activeConversationId = id;
  const conv = allConversations.find(c => c.id === id);
  chatTitle.textContent = conv ? conv.title : 'Conversation';

  // Update active state
  document.querySelectorAll('.conv-item').forEach(el => {
    el.classList.toggle('active', el.dataset.id === id);
  });

  messagesContainer.innerHTML = '';
  welcomeScreen.classList.add('hidden');

  try {
    const res = await apiFetch(`/api/conversations/${id}/messages`);
    const messages = await res.json();

    if (messages.length === 0) {
      showWelcomeScreen();
      return;
    }

    messages.forEach(msg => appendMessage(msg.role, msg.content, new Date(msg.createdAt)));
    scrollToBottom();
  } catch (err) {
    console.error('Failed to load messages:', err);
  }
}

async function deleteConversation(id, event) {
  event.stopPropagation();
  if (!confirm('Delete this conversation?')) return;

  try {
    await apiFetch(`/api/conversations/${id}`, { method: 'DELETE' });
    allConversations = allConversations.filter(c => c.id !== id);

    if (activeConversationId === id) {
      activeConversationId = null;
      chatTitle.textContent = 'Study Assistant';
      messagesContainer.innerHTML = '';
      showWelcomeScreen();
    }

    renderConversations();
  } catch (err) {
    console.error('Failed to delete:', err);
  }
}

function startNewChat() {
  activeConversationId = null;
  chatTitle.textContent = 'Study Assistant';
  messagesContainer.innerHTML = '';
  showWelcomeScreen();
  document.querySelectorAll('.conv-item').forEach(el => el.classList.remove('active'));
  messageInput.focus();
}

// ─── Welcome Screen ────────────────────────────────────
function showWelcomeScreen() {
  welcomeScreen.classList.remove('hidden');
}

function hideWelcomeScreen() {
  welcomeScreen.classList.add('hidden');
}

// ─── Sending Messages ─────────────────────────────────
async function sendMessage() {
  const text = messageInput.value.trim();
  if (!text || isTyping) return;

  hideWelcomeScreen();
  messageInput.value = '';
  messageInput.style.height = 'auto';

  appendMessage('user', text);
  scrollToBottom();

  const typingEl = showTypingIndicator();
  isTyping = true;
  sendBtn.disabled = true;

  try {
    const res = await apiFetch('/api/chat', {
      method: 'POST',
      body: JSON.stringify({ message: text, conversationId: activeConversationId })
    });
    const data = await res.json();

    removeTypingIndicator(typingEl);

    if (!res.ok) throw new Error(data.error || 'Failed to get response');

    // If new conversation was created
    if (!activeConversationId) {
      activeConversationId = data.conversationId;
      await loadConversations();
      // Highlight new conv
      setTimeout(() => {
        document.querySelectorAll('.conv-item').forEach(el => {
          el.classList.toggle('active', el.dataset.id === activeConversationId);
        });
      }, 100);
      // Update title
      const conv = allConversations.find(c => c.id === data.conversationId);
      if (conv) chatTitle.textContent = conv.title;
    }

    appendMessage('assistant', data.message);
    scrollToBottom();
  } catch (err) {
    removeTypingIndicator(typingEl);
    appendMessage('assistant', `⚠️ **Error:** ${err.message}\n\nPlease check your Groq API key in the \`.env\` file.`);
    scrollToBottom();
  } finally {
    isTyping = false;
    sendBtn.disabled = false;
    messageInput.focus();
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
      <div class="msg-time">${timeStr}</div>
    </div>
  `;

  // Add copy buttons to code blocks
  div.querySelectorAll('pre').forEach(pre => {
    const btn = pre.querySelector('.btn-copy');
    if (btn) {
      btn.addEventListener('click', () => {
        const code = pre.querySelector('code');
        navigator.clipboard.writeText(code.textContent).then(() => {
          btn.textContent = '✓ Copied';
          setTimeout(() => btn.textContent = 'Copy', 2000);
        });
      });
    }
  });

  messagesContainer.appendChild(div);
}

// ─── Typing Indicator ─────────────────────────────────
function showTypingIndicator() {
  const div = document.createElement('div');
  div.className = 'message assistant typing-indicator';
  div.innerHTML = `
    <div class="msg-avatar">🎓</div>
    <div class="msg-content">
      <div class="msg-bubble">
        <div class="typing-dots">
          <span></span><span></span><span></span>
        </div>
      </div>
    </div>
  `;
  messagesContainer.appendChild(div);
  scrollToBottom();
  return div;
}

function removeTypingIndicator(el) {
  if (el && el.parentNode) el.remove();
}

// ─── Markdown Renderer ────────────────────────────────
function renderMarkdown(text) {
  let html = escapeHtml(text);

  // Code blocks with language
  html = html.replace(/```(\w+)?\n?([\s\S]*?)```/g, (_, lang, code) => {
    const language = lang || 'code';
    return `<pre><div class="code-header"><span class="code-lang">${language}</span><button class="btn-copy">Copy</button></div><code>${code.trim()}</code></pre>`;
  });

  // Inline code
  html = html.replace(/`([^`]+)`/g, '<code>$1</code>');

  // Bold
  html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');

  // Italic
  html = html.replace(/\*(.+?)\*/g, '<em>$1</em>');

  // Blockquote
  html = html.replace(/^&gt; (.+)$/gm, '<blockquote>$1</blockquote>');

  // Headings
  html = html.replace(/^### (.+)$/gm, '<h3>$1</h3>');
  html = html.replace(/^## (.+)$/gm, '<h2>$1</h2>');
  html = html.replace(/^# (.+)$/gm, '<h1>$1</h1>');

  // Unordered lists
  html = html.replace(/^[\-\*] (.+)$/gm, '<li>$1</li>');
  html = html.replace(/(<li>.*<\/li>(\n|$))+/g, (m) => `<ul>${m}</ul>`);

  // Ordered lists
  html = html.replace(/^\d+\. (.+)$/gm, '<li>$1</li>');

  // Horizontal rule
  html = html.replace(/^---$/gm, '<hr>');

  // Paragraphs (double newlines)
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
  setTimeout(() => {
    messagesContainer.scrollTop = messagesContainer.scrollHeight;
  }, 50);
}

function logout() {
  if (confirm('Sign out?')) {
    localStorage.clear();
    window.location.href = '/login.html';
  }
}

// ─── Input auto-resize + Enter to send ────────────────
messageInput.addEventListener('input', function () {
  this.style.height = 'auto';
  this.style.height = Math.min(this.scrollHeight, 120) + 'px';
});

messageInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    sendMessage();
  }
});

// ─── Suggestion chips ─────────────────────────────────
document.querySelectorAll('.chip').forEach(chip => {
  chip.addEventListener('click', () => {
    messageInput.value = chip.dataset.prompt || chip.textContent;
    messageInput.dispatchEvent(new Event('input'));
    messageInput.focus();
  });
});

// ─── Sidebar toggle (mobile) ──────────────────────────
const sidebar = document.querySelector('.sidebar');
const sidebarToggle = document.getElementById('sidebarToggle');

if (sidebarToggle) {
  sidebarToggle.addEventListener('click', () => {
    sidebar.classList.toggle('open');
  });
}

document.addEventListener('click', (e) => {
  if (window.innerWidth <= 768 && sidebar.classList.contains('open')) {
    if (!sidebar.contains(e.target) && e.target !== sidebarToggle) {
      sidebar.classList.remove('open');
    }
  }
});

// ─── Start ────────────────────────────────────────────
init();

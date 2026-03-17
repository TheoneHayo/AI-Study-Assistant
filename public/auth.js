// auth.js — handles login & signup

const API = '';  // same origin

function showError(id, msg) {
  const el = document.getElementById(id);
  el.textContent = msg;
  el.classList.add('show');
}

function hideError(id) {
  const el = document.getElementById(id);
  if (el) el.classList.remove('show');
}

function setLoading(btnId, loading, text) {
  const btn = document.getElementById(btnId);
  if (!btn) return;
  if (loading) {
    btn.disabled = true;
    btn.innerHTML = `<span class="loading-spinner"></span>`;
  } else {
    btn.disabled = false;
    btn.textContent = text;
  }
}

// ─── Signup ──────────────────────────────────────────
const signupForm = document.getElementById('signupForm');
if (signupForm) {
  signupForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    hideError('signupError');

    const name = document.getElementById('name').value.trim();
    const email = document.getElementById('email').value.trim();
    const password = document.getElementById('password').value;

    if (!name || !email || !password) {
      return showError('signupError', 'Please fill in all fields.');
    }
    if (password.length < 6) {
      return showError('signupError', 'Password must be at least 6 characters.');
    }

    setLoading('signupBtn', true);

    try {
      const res = await fetch(`${API}/api/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, password })
      });
      const data = await res.json();

      if (!res.ok) throw new Error(data.error || 'Signup failed');

      localStorage.setItem('sa_token', data.token);
      localStorage.setItem('sa_user', JSON.stringify(data.user));
      window.location.href = '/';
    } catch (err) {
      showError('signupError', err.message);
      setLoading('signupBtn', false, 'Create Account');
    }
  });
}

// ─── Login ───────────────────────────────────────────
const loginForm = document.getElementById('loginForm');
if (loginForm) {
  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    hideError('loginError');

    const email = document.getElementById('email').value.trim();
    const password = document.getElementById('password').value;

    if (!email || !password) {
      return showError('loginError', 'Please fill in all fields.');
    }

    setLoading('loginBtn', true);

    try {
      const res = await fetch(`${API}/api/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
      });
      const data = await res.json();

      if (!res.ok) throw new Error(data.error || 'Login failed');

      localStorage.setItem('sa_token', data.token);
      localStorage.setItem('sa_user', JSON.stringify(data.user));
      window.location.href = '/';
    } catch (err) {
      showError('loginError', err.message);
      setLoading('loginBtn', false, 'Sign In');
    }
  });
}

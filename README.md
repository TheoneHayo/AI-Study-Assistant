# 🎓 AI Study Assistant

A full-stack AI-powered study app with auth, chat history, and beautiful UI.

## Setup

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Configure environment:**
   Edit `.env` and add your keys:
   ```
   GROQ_API_KEY=your_groq_api_key_here
   JWT_SECRET=any_long_random_string_here
   PORT=3000
   ```

3. **Run the server:**
   ```bash
   node server.js
   ```

4. **Open in browser:**
   Visit http://localhost:3000

## Features
- ✅ Signup / Login with JWT authentication
- ✅ Saved chat history per user
- ✅ Sidebar with all conversations
- ✅ Typing animation
- ✅ Markdown + code block rendering with copy button
- ✅ Enter to send, Shift+Enter for new line
- ✅ Suggestion chips on welcome screen
- ✅ Delete conversations
- ✅ Mobile responsive

## Stack
- **Frontend:** HTML, CSS, Vanilla JS
- **Backend:** Node.js + Express
- **Database:** lowdb (JSON file)
- **Auth:** bcryptjs + jsonwebtoken
- **AI:** Groq API (llama3-8b-8192)

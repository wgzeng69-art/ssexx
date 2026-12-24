// the panel for joining a conversation: the last few lines, and what you can say
export class ChatPanel {
  constructor(root, onReply, onBye) {
    const el = (this.el = document.createElement('div'));
    el.className = 'chat-panel'; el.style.display = 'none';
    root.appendChild(el);
    this.onReply = onReply; this.onBye = onBye; this.n = 0;
    el.addEventListener('pointerdown', (e) => e.stopPropagation());
    el.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.i === undefined) this.onBye(); else this.onReply(+b.dataset.i);
    });
    window.addEventListener('keydown', (e) => {
      const i = ['Digit1', 'Digit2', 'Digit3'].indexOf(e.code);
      if (this.el.style.display !== 'none' && i >= 0 && i < this.n) this.onReply(i);
    });
  }

  show(log, replies) {
    this.n = replies.length;
    this.el.textContent = '';
    const add = (tag, cls, text, to = this.el) => { const d = document.createElement(tag); d.className = cls; if (text) d.textContent = text; to.appendChild(d); return d; };
    for (const l of log) { const p = add('p', l.you ? 'chat-you' : ''); add('b', '', l.name + ': ', p); add('span', '', l.text, p); }
    const row = add('div', 'chat-replies');
    replies.forEach((r, i) => { add('button', '', r, row).dataset.i = i; });
    add('button', 'chat-bye', replies.length ? 'Bye' : 'Bye! See you', row);
    this.el.style.display = '';
  }

  hide() { this.el.style.display = 'none'; this.n = 0; }
}

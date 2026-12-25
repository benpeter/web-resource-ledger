// tva
/**
 * Just enough of the DOM to run a dashboard view in a unit test: elements,
 * text, ids, classes, attributes, events and focus. innerHTML can only clear.
 * As in Chrome, a focused element that is disabled, hidden or removed loses the
 * focus, and it doesn't come back by itself.
 */

const matches = (el, selector) => selector.split(',').some((part) => {
  const tokens = part.trim().match(/^[a-z][a-z0-9]*|#[\w-]+|\.[\w-]+|\[[\w-]+(?:="[^"]*")?\]/gi) ?? [];
  return tokens.length > 0 && tokens.every((token) => {
    if (token[0] === '#') return el.id === token.slice(1);
    if (token[0] === '.') return el.className.split(/\s+/).includes(token.slice(1));
    if (token[0] === '[') {
      const [, name, , value] = /^\[([\w-]+)(="([^"]*)")?\]$/.exec(token);
      return value === undefined ? el.getAttribute(name) !== null : el.getAttribute(name) === value;
    }
    return el.tagName === token.toUpperCase();
  });
});

const camel = (name) => name.replace(/-(\w)/g, (_, c) => c.toUpperCase());

export function miniDocument() {
  class Text {
    constructor(text) { this.textContent = String(text); this.parentNode = null; }
  }
  class Element {
    constructor(tag) {
      Object.assign(this, { tagName: tag.toUpperCase(), childNodes: [], parentNode: null, attributes: {}, listeners: {}, style: {}, dataset: {}, id: '', className: '', hidden: false, checked: false });
    }
    get classList() {
      return {
        add: (name) => { this.className = `${this.className} ${name}`.trim(); },
        remove: (name) => { this.className = this.className.split(/\s+/).filter((c) => c !== name).join(' '); },
      };
    }
    get children() { return this.childNodes.filter((n) => n instanceof Element); }
    get firstChild() { return this.childNodes[0] ?? null; }
    get lastChild() { return this.childNodes.at(-1) ?? null; }
    get nextSibling() { return this.parentNode?.childNodes[this.parentNode.childNodes.indexOf(this) + 1] ?? null; }
    get disabled() { return this.off ?? false; }
    set disabled(off) { this.off = Boolean(off); if (this.off && focused === this) focused = doc.body; }
    get isVisible() { return !this.hidden && this.style.display !== 'none' && (this === doc.body || Boolean(this.parentNode?.isVisible)); }
    get isConnected() { return this === doc.body || Boolean(this.parentNode?.isConnected); }
    get textContent() { return this.childNodes.map((n) => n.textContent).join(''); }
    set textContent(text) { this.clear(); if (text !== '') this.appendChild(new Text(text)); }
    set innerHTML(html) { if (html !== '') throw new Error('innerHTML with content'); this.clear(); }
    clear() { for (const n of this.childNodes) n.parentNode = null; this.childNodes = []; }
    get value() { return this.set ?? (this.tagName === 'SELECT' ? this.children[0]?.value ?? '' : ''); }
    set value(value) { this.set = String(value); }
    appendChild(node) { return this.insertBefore(node, null); }
    insertBefore(node, before) {
      if (node.tagName === 'FRAGMENT') {
        for (const child of [...node.childNodes]) this.insertBefore(child, before);
        return node;
      }
      node.parentNode?.removeChild(node);
      node.parentNode = this;
      const at = before ? this.childNodes.indexOf(before) : this.childNodes.length;
      if (at < 0) throw new Error('insertBefore: not a child');
      this.childNodes.splice(at, 0, node);
      return node;
    }
    removeChild(node) { this.childNodes = this.childNodes.filter((n) => n !== node); node.parentNode = null; }
    remove() { this.parentNode?.removeChild(this); }
    replaceWith(node) { this.parentNode.insertBefore(node, this); this.remove(); }
    setAttribute(name, value) { if (name === 'id') this.id = String(value); else if (name === 'href') this.href = String(value); else this.attributes[name] = String(value); }
    getAttribute(name) {
      if (name === 'id') return this.id || null;
      if (name === 'href') return this.href ?? null;
      if (name.startsWith('data-')) return this.dataset[camel(name.slice(5))] ?? null;
      return this.attributes[name] ?? null;
    }
    removeAttribute(name) { delete this.attributes[name]; }
    addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
    dispatch(type, event = {}) { for (const fn of this.listeners[type] ?? []) fn({ preventDefault() {}, stopPropagation() {}, target: this, ...event }); }
    click() { if (!this.disabled) this.dispatch('click'); }
    focus() { if (!this.disabled) focused = this; }
    select() {}
    // Tables
    add(tag) { return this.appendChild(new Element(tag)); }
    createTHead() { return this.add('thead'); }
    createTBody() { return this.add('tbody'); }
    insertRow() { return this.add('tr'); }
    insertCell() { return this.add('td'); }
    get rows() { return this.lines ?? this.querySelectorAll('tr'); }
    set rows(lines) { this.lines = lines; } // of a textarea
    get cells() { return this.children; }
    all() { return this.children.flatMap((child) => [child, ...child.all()]); }
    querySelectorAll(selector) { return this.all().filter((el) => matches(el, selector)); }
    querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
  }
  let focused = null;
  const doc = {
    title: '',
    visibilityState: 'visible',
    get activeElement() {
      if (!focused?.isVisible) focused = doc.body;
      return focused;
    },
    body: null,
    createElement: (tag) => new Element(tag),
    createElementNS: (_, tag) => new Element(tag),
    createTextNode: (text) => new Text(text),
    createDocumentFragment: () => new Element('fragment'),
    getElementById: (id) => doc.body.all().find((el) => el.id === id) ?? null,
    querySelector: (selector) => doc.body.querySelector(selector),
    querySelectorAll: (selector) => doc.body.querySelectorAll(selector),
    addEventListener() {},
    removeEventListener() {},
  };
  doc.body = new Element('body');
  const view = doc.createElement('main');
  view.id = 'view';
  doc.body.appendChild(view);
  return doc;
}

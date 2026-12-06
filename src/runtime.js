// Template runtime for the .dc.html components (readable replacement for the original runtime.min.js).
//
// A component is window.__CLS[name] (a React class with renderVals()) plus window.__COMPS[name].tpl (an HTML string).
// Supported template syntax: {{path.to.value}} in text and attributes, <sc-for list as>, <sc-if value>,
// <dc-import name="Other" prop="...">. Event attributes (onClick, ...) take functions; style is a CSS string.
//
// Changes from the original:
//  - Keys come from the element's position in the TEMPLATE, not in the rendered output. Before, an <sc-if> that
//    switched off shifted every later sibling's key, so React matched the wrong nodes (the desktop rail stayed in
//    the DOM on phones, stale, on top of the emblem).
//  - Parsed style objects are cached by their string, so an unchanged style is the same object between renders and
//    React skips diffing it. (Most styles are static or change rarely; per-frame motion is written via CSS vars.)
(function () {
  const h = React.createElement;
  const EVENTS = { onclick: 'onClick', onmouseenter: 'onMouseEnter', onmouseleave: 'onMouseLeave', onmousemove: 'onMouseMove', onscroll: 'onScroll', onfocus: 'onFocus', onblur: 'onBlur', onkeydown: 'onKeyDown', ontouchstart: 'onTouchStart', ontouchmove: 'onTouchMove', ontouchend: 'onTouchEnd', onwheel: 'onWheel', onsubmit: 'onSubmit', oninput: 'onInput', onchange: 'onChange' };
  const ATTRS = { class: 'className', for: 'htmlFor', tabindex: 'tabIndex', fetchpriority: 'fetchPriority', 'stroke-width': 'strokeWidth', 'stroke-dasharray': 'strokeDasharray', 'stroke-linecap': 'strokeLinecap', viewbox: 'viewBox', autocomplete: 'autoComplete', autocapitalize: 'autoCapitalize', spellcheck: 'spellCheck', novalidate: 'noValidate', crossorigin: 'crossOrigin', draggable: 'draggable', role: 'role' };
  const VOID = { img: 1, br: 1, input: 1, hr: 1, meta: 1, link: 1, path: 1, circle: 1 };
  const parsed = {};

  function lookup(expr, scope) {
    expr = expr.trim();
    if (expr === 'true') return true;
    if (expr === 'false') return false;
    if (/^-?\d+(\.\d+)?$/.test(expr)) return Number(expr);
    let v = scope;
    for (const k of expr.split('.')) { if (v == null) return undefined; v = v[k]; }
    return v;
  }
  function interp(str, scope) {
    const whole = /^\{\{([^}]+)\}\}$/.exec(str.trim());
    if (whole) return lookup(whole[1], scope);
    return str.replace(/\{\{([^}]+)\}\}/g, (m, e) => { const v = lookup(e, scope); return v == null ? '' : String(v); });
  }

  const styleCache = new Map();
  function parseStyle(css) {
    let out = styleCache.get(css);
    if (out) return out;
    out = {};
    css.split(';').forEach((decl) => {
      const i = decl.indexOf(':');
      if (i < 0) return;
      let k = decl.slice(0, i).trim();
      const v = decl.slice(i + 1).trim();
      if (!k) return;
      if (!k.startsWith('--')) k = k.replace(/^-webkit-/, 'Webkit-').replace(/-([a-z])/g, (m, c) => c.toUpperCase());
      out[k] = v;
    });
    if (styleCache.size > 4000) styleCache.clear(); // bounded: per-frame values would otherwise grow it forever
    styleCache.set(css, out);
    return out;
  }

  const classes = {};
  function component(name) {
    if (classes[name]) return classes[name];
    const C = window.__CLS[name];
    C.prototype.render = function () {
      const out = children(templateBody(name), this.renderVals(), 'k');
      return out.length === 1 ? out[0] : h(React.Fragment, null, ...out);
    };
    return (classes[name] = C);
  }
  function templateBody(name) {
    if (!parsed[name]) parsed[name] = new DOMParser().parseFromString('<body>' + window.__COMPS[name].tpl + '</body>', 'text/html').body;
    return parsed[name];
  }


  // Render a template node's children. `prefix` makes keys unique and stable per template position.
  function children(parent, scope, prefix) {
    const out = [];
    const nodes = parent.childNodes;
    for (let idx = 0; idx < nodes.length; idx++) {
      const r = node(nodes[idx], scope, prefix + '.' + idx);
      if (r == null) continue;
      if (Array.isArray(r)) { for (const x of r) out.push(x); } else out.push(r);
    }
    return out;
  }

  function node(n, scope, key) {
    if (n.nodeType === 3) {
      const t = n.nodeValue;
      if (!t.trim()) return null;
      return t.indexOf('{{') >= 0 ? interp(t, scope) : t;
    }
    if (n.nodeType !== 1) return null;
    const tag = n.tagName.toLowerCase();

    if (tag === 'sc-for') {
      const list = interp(n.getAttribute('list'), scope) || [];
      const as = n.getAttribute('as');
      const out = [];
      list.forEach((item, i) => {
        const sub = Object.assign({}, scope, { [as]: item, $index: i });
        for (const x of children(n, sub, key + ':' + i)) out.push(x);
      });
      return out;
    }
    if (tag === 'sc-if') return interp(n.getAttribute('value'), scope) ? children(n, scope, key + '?') : null;
    if (tag === 'dc-import') {
      const props = { key };
      for (const a of n.attributes) {
        if (a.name === 'name' || a.name.startsWith('hint-')) continue;
        props[a.name.replace(/-([a-z])/g, (m, c) => c.toUpperCase())] = interp(a.value, scope);
      }
      return h(component(n.getAttribute('name')), props);
    }

    const props = { key };
    for (const a of n.attributes) {
      let name = a.name;
      const v = interp(a.value, scope);
      if (name.startsWith('ev-') && EVENTS['on' + name.slice(3)]) { name = 'on' + name.slice(3); if (typeof v === 'function') props[EVENTS[name]] = v; }
      else if (name.startsWith('on') && EVENTS[name]) { if (typeof v === 'function') props[EVENTS[name]] = v; }
      else if (name === 'style') props.style = parseStyle(String(v));
      else if (name === 'ref') { if (v) props.ref = v; }
      else { name = ATTRS[name] || name; props[name] = v; }
    }
    const kids = VOID[tag] ? [] : children(n, scope, key);
    return h(tag, props, ...kids);
  }

  window.__mount = function () {
    const root = ReactDOM.createRoot(document.getElementById('app'));
    window.__cfRoot = root; // the boot script unmounts it if startup fails
    root.render(h(component('Main'), window.__PROPS || {}));
  };
  window.__mount();
})();

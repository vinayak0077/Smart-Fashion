// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import {
  h,
  escapeText,
  isSafeUrl,
  setSafeHTML,
  clear,
  replaceContent,
} from '../../src/core/dom.js';

describe('dom.h()', () => {
  it('treats text as TEXT, never as HTML', () => {
    const el = h('p', {}, '<img src=x onerror=alert(1)>');
    expect(el.textContent).toBe('<img src=x onerror=alert(1)>');
    expect(el.querySelector('img')).toBeNull();
  });
  it('builds attributes, classes, dataset, style variables and children', () => {
    const el = h(
      'div',
      { class: ['a', false, 'b'], dataset: { id: '7' }, style: { '--x': '3' }, title: 'hi' },
      [h('span', {}, 'one'), 2, null, ['three']]
    );
    expect(el.className).toBe('a b');
    expect(el.dataset.id).toBe('7');
    expect(el.style.getPropertyValue('--x')).toBe('3');
    expect(el.getAttribute('title')).toBe('hi');
    expect(el.textContent).toBe('one2three');
  });
  it('wires events and form properties', () => {
    const fn = vi.fn();
    const button = h('button', { onClick: fn, type: 'button' }, 'Go');
    button.click();
    expect(fn).toHaveBeenCalledTimes(1);
    const input = h('input', { value: 'abc', disabled: true });
    expect(input.value).toBe('abc');
    expect(input.disabled).toBe(true);
  });
  it('blocks dangerous tags and props', () => {
    expect(() => h('script')).toThrow();
    expect(() => h('iframe')).toThrow();
    expect(() => h('div', { innerHTML: '<b>x</b>' })).toThrow();
    expect(() => h('div', { style: 'color:red' })).toThrow();
    expect(() => h('div', { onClick: 'alert(1)' })).toThrow();
    expect(() => h('<img>')).toThrow();
  });
  it('drops javascript: and data: links', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(h('a', { href: 'javascript:alert(1)' }).hasAttribute('href')).toBe(false);
    expect(h('a', { href: 'java\nscript:alert(1)' }).hasAttribute('href')).toBe(false);
    expect(h('a', { href: 'data:text/html,x' }).hasAttribute('href')).toBe(false);
    expect(h('a', { href: '//evil.example' }).hasAttribute('href')).toBe(false);
    expect(h('a', { href: '/shop' }).getAttribute('href')).toBe('/shop');
    expect(h('a', { href: 'https://example.com' }).getAttribute('href')).toBe(
      'https://example.com'
    );
    expect(h('a', { href: 'mailto:a@b.co' }).hasAttribute('href')).toBe(true);
    warn.mockRestore();
  });
  it('escapeText, isSafeUrl, clear and replaceContent', () => {
    expect(escapeText(`<a href="x">'&'</a>`)).toBe(
      '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;'
    );
    expect(isSafeUrl('#top')).toBe(true);
    expect(isSafeUrl('vbscript:x')).toBe(false);
    const el = h('div', {}, 'a');
    replaceContent(el, h('b', {}, 'x'), 'y');
    expect(el.textContent).toBe('xy');
    expect(clear(el).childNodes).toHaveLength(0);
  });
});

describe('dom.setSafeHTML() (DOMPurify allowlist)', () => {
  const run = (html) => {
    const el = document.createElement('div');
    setSafeHTML(el, html);
    return el;
  };
  it('removes scripts, event handlers, styles, iframes and forms', () => {
    const el = run(
      '<p onclick="x()">hi<script>alert(1)</script><style>p{}</style><iframe src="https://e.x"></iframe><form><input></form></p>'
    );
    expect(el.querySelector('script, style, iframe, form, input')).toBeNull();
    expect(el.querySelector('p').hasAttribute('onclick')).toBe(false);
    expect(el.textContent).toContain('hi');
  });
  it('removes javascript: / data: URLs and onerror', () => {
    const el = run(
      '<a href="javascript:alert(1)">x</a><img src="data:image/png;base64,AAAA"><img src="/ok.jpg" onerror="y()" alt="ok">'
    );
    expect(el.querySelector('a').hasAttribute('href')).toBe(false);
    const [bad, good] = el.querySelectorAll('img');
    expect(bad.hasAttribute('src')).toBe(false);
    expect(good.getAttribute('src')).toBe('/ok.jpg');
    expect(good.hasAttribute('onerror')).toBe(false);
  });
  it('keeps normal formatting and adds rel="noopener noreferrer" to new-tab links', () => {
    const el = run(
      '<h2>T</h2><p><strong>b</strong> <em>i</em> <a href="https://example.com" target="_blank">l</a> <a href="/x" target="_top">m</a></p><ul><li>one</li></ul>'
    );
    expect(el.querySelector('h2')).not.toBeNull();
    expect(el.querySelector('ul li').textContent).toBe('one');
    const [blank, other] = el.querySelectorAll('a');
    expect(blank.getAttribute('rel')).toBe('noopener noreferrer');
    expect(other.hasAttribute('target')).toBe(false);
  });
  it('keeps harmless attributes (width, height, loading, colspan) on images and tables', () => {
    const el = run(
      '<img src="/a.jpg" alt="a" width="100" height="50" loading="lazy"><table><tr><td colspan="2">x</td></tr></table>'
    );
    const img = el.querySelector('img');
    expect([
      img.getAttribute('width'),
      img.getAttribute('height'),
      img.getAttribute('loading'),
    ]).toEqual(['100', '50', 'lazy']);
    expect(el.querySelector('td').getAttribute('colspan')).toBe('2');
  });
  it('strips data-* and class/style attributes', () => {
    const el = run('<p class="x" style="color:red" data-a="1" id="i">t</p>');
    const p = el.querySelector('p');
    expect(['class', 'style', 'data-a', 'id'].some((a) => p.hasAttribute(a))).toBe(false);
  });
  it('tolerates null/undefined', () => {
    expect(run(null).innerHTML).toBe('');
    expect(run(undefined).childNodes).toHaveLength(0);
  });
});

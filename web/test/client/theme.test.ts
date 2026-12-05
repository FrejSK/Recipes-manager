import { afterEach, beforeEach, expect, it } from 'vitest';

import { applyTheme, readTheme, saveTheme, setTheme } from '../../src/client/lib/theme';

function reset() {
  localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
  document.head.innerHTML = '';
}

beforeEach(reset);
afterEach(reset);

it('defaults to auto when nothing is stored', () => {
  expect(readTheme()).toBe('auto');
});

it('treats an invalid stored value as auto', () => {
  localStorage.setItem('recepty-theme', 'purple');
  expect(readTheme()).toBe('auto');
});

it('reads a stored light or dark choice', () => {
  localStorage.setItem('recepty-theme', 'dark');
  expect(readTheme()).toBe('dark');
  localStorage.setItem('recepty-theme', 'light');
  expect(readTheme()).toBe('light');
});

it('saveTheme stores light/dark and removes the key for auto', () => {
  saveTheme('dark');
  expect(localStorage.getItem('recepty-theme')).toBe('dark');
  saveTheme('auto');
  expect(localStorage.getItem('recepty-theme')).toBeNull();
});

it('applyTheme sets and removes data-theme', () => {
  applyTheme('dark');
  expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  applyTheme('light');
  expect(document.documentElement.getAttribute('data-theme')).toBe('light');
  applyTheme('auto');
  expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
});

it('setTheme persists and applies', () => {
  setTheme('light');
  expect(localStorage.getItem('recepty-theme')).toBe('light');
  expect(document.documentElement.getAttribute('data-theme')).toBe('light');
});

it('applyTheme keeps the theme-color metas in step', () => {
  document.head.innerHTML =
    '<meta name="theme-color" content="#FAF8F5" media="(prefers-color-scheme: light)">' +
    '<meta name="theme-color" content="#1C1917" media="(prefers-color-scheme: dark)">';
  applyTheme('dark');
  const metas = [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')];
  expect(metas.map((m) => m.content)).toEqual(['#1C1917', '#1C1917']);
  applyTheme('auto');
  expect(metas.map((m) => m.content)).toEqual(['#FAF8F5', '#1C1917']);
});

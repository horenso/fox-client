import { test, expect } from 'playwright/test';
import { uiSnapshot } from '../integration/browser';

test.beforeEach(async ({ page }) => {
  // Recorded-session snapshots deliberately use the deterministic SVG renderer.
  await page.addInitScript(() => localStorage.setItem('foxwq-web.dimension', '2'));
});

test('replay snapshots retain the visible stones and the current last-move marker', async ({ page }) => {
  await page.goto('/?dev-screen=board-white');
  const stones = page.locator('#board .board-stones .stone');
  await expect(stones.first()).toBeVisible();
  await expect(page.locator('#board .last-move')).toHaveCount(1);
  const snapshot = await uiSnapshot(page);
  expect(snapshot.board.visible).toBe(true);
  expect(snapshot.board.stones).toHaveLength(await stones.count());
  expect(snapshot.board.stones.length).toBeGreaterThan(0);
  expect(snapshot.board.stones.some(stone => stone.color === 'black')).toBe(true);
  expect(snapshot.board.stones.some(stone => stone.color === 'white')).toBe(true);
  expect(snapshot.board.annotations.some(html => html.includes('class="last-move"'))).toBe(true);
});

test('replay snapshots include both colors of confirmed counting territory', async ({ page }) => {
  await page.goto('/?dev-screen=counting-result');
  await expect(page.locator('#board .counted-territory .territory-black').first()).toBeVisible();
  await expect(page.locator('#board .counted-territory .territory-white').first()).toBeVisible();
  const { board } = await uiSnapshot(page);
  expect(board.annotations.some(html => html.includes('territory-black'))).toBe(true);
  expect(board.annotations.some(html => html.includes('territory-white'))).toBe(true);
});

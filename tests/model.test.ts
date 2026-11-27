import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { matches, nextReset, type Profile } from '../src/model';
import { WindowBar } from '../src/UsageWindowBar';

describe('dashboard data', () => {
  it('sorts resets chronologically and ignores stale windows', () => {
    const now = 1_400_000_000_000;
    const profiles = [
      { name: 'Studio', email: 'studio@example.com', state: 'stale', windows: [{ key: 'primary', used: 20, minutes: 300, reset: now + 5400000 }] },
      { name: 'Research', state: 'near', windows: [{ key: 'primary', used: 80, minutes: 300, reset: now + 2 * 5400000 }] },
    ] as Profile[];
    expect(nextReset(profiles, now)).toBe(now + 2 * 5400000);
    expect(nextReset(profiles, now + 86400000 * 10)).toBeNull();
    expect(matches(profiles[0], 'STUDIO')).toBe(true);
  });
});

describe('usage window component', () => {
  it('localizes the duration and exposes precise progress to assistive technology', () => {
    const html = renderToStaticMarkup(createElement(WindowBar, {
      window: { key: 'secondary', used: 82.5, minutes: 10080, reset: null },
      stale: false, language: 'pl', t: (_en, pl) => pl,
    }));
    expect(html).toContain('role="progressbar"');
    expect(html).toContain('aria-label="Tydzień"');
    expect(html).toContain('aria-valuenow="17.5"');
    expect(html).toContain('Pozostało 18%');
    expect(html).toContain('Wykorzystano 82,5%');
    expect(html).toContain('class="amber"');
  });

  it.each([[24, 76], [100, 0], [0, 100], [83.5, 16]])('displays the 5h limit like Codex when %s%% is used', (used, left) => {
    const html = renderToStaticMarkup(createElement(WindowBar, {
      window: { key: 'primary', used, minutes: 300, reset: null },
      stale: true, language: 'en', t: (en) => en,
    }));
    expect(html).toContain('aria-label="5h window"');
    expect(html).toContain('aria-valuetext="' + left + '% left"');
    expect(html).toContain('width:' + (100 - used) + '%');
    expect(html).toContain('Last reading');
  });
});

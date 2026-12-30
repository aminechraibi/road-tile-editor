import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { RoadTileRenderer } from './RoadTileRenderer';

const render = (typeId: string) => renderToStaticMarkup(<svg><RoadTileRenderer typeId={typeId} /></svg>);

describe('RoadTileRenderer transparent exteriors', () => {
  it.each(['straight', 'curve_standard', 'junction_t', 'junction_four_way'])(
    'renders %s without exterior concrete fills',
    (typeId) => expect(render(typeId)).not.toContain('fill="url(#concreteCurb)"')
  );

  it('keeps the roundabout exterior transparent while preserving its center-island curb', () => {
    const markup = render('roundabout_standard');
    expect(markup).not.toContain('width="480" height="480" fill="url(#concreteCurb)"');
    expect(markup).toContain('r="100" fill="url(#concreteCurb)"');
  });

  it('uses inward-curving corner fillets on the T-junction asphalt path', () => {
    const markup = render('junction_t');
    expect(markup).toContain('A 20 20 0 0 1 150 130');
    expect(markup).toContain('A 20 20 0 0 1 130 10');
  });

  it('renders Bezier straights with vertical-tangent seams and butt linecaps', () => {
    const markup = renderToStaticMarkup(
      <svg><RoadTileRenderer typeId="straight" bezierOffset={24} /></svg>
    );
    expect(markup).toContain('M 80 0 C 80 40, 104 40, 104 80 C 104 120, 80 120, 80 160');
    expect(markup).toContain('stroke-linecap="butt"');
    expect(markup).not.toContain('stroke-linecap="square"');
  });
});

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
});

// NY Comedy Club puts the bill inside the event title. The titles have the shape of real rows
// in public/data/nycc-cache.json, December 2026; the names are made up.
const test = require('node:test');
const assert = require('node:assert/strict');
const { nyccExtractLineup } = require('../lib/club-scrapers');

test('a "w/" bill keeps its first name', () => {
  assert.deepEqual(nyccExtractLineup('Stand-Up On The Spot w/ Ann Alpha, Bob Bravo, Cat Charlie, Dan Delta & Eve Echo'),
    ['Ann Alpha', 'Bob Bravo', 'Cat Charlie', 'Dan Delta', 'Eve Echo']);
  assert.deepEqual(nyccExtractLineup('Story Warz w/ Big Al Foxtrot, Gus G Golf + Special Guests'),
    ['Big Al Foxtrot', 'Gus G Golf']);
});

test('"Hosted by" splits the last comic from the host', () => {
  assert.deepEqual(nyccExtractLineup('The 30/30 Series ft: Hal Hotel + Ida India Hosted by Jo Juliet'),
    ['Hal Hotel', 'Ida India', 'Jo Juliet']);
});

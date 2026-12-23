import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readReturn, messageFor, readPending } from '../../public/js/oauthReturn.js';
import { scrubProviderTokens } from '../../public/js/providerToken.js';

const at = (tail) => readReturn(`https://app.test/app.html${tail}`);

test('a plain address is not a redirect return', () => {
  assert.deepEqual(at(''), { error: null, cleanPath: null });
});

test('known error codes map to our own keys, from the query or the fragment', () => {
  assert.equal(at('?error=access_denied&error_code=access_denied').error, 'access_denied');
  assert.equal(at('#error=server_error&error_code=identity_already_exists').error, 'identity_already_exists');
  assert.equal(at('?error=invalid_request&error_code=bad_oauth_state').error, 'expired');
});

test('text from the URL never reaches the message', () => {
  for (const tail of ['?error=%3Cb%3Ehi&error_description=Call+0800', '?error_code=__proto__', '?error_description=Send+money']) {
    const { error } = at(tail);
    assert.equal(error, 'unknown');
    assert.equal(messageFor(error), 'Google sign-in did not work. Please try again.');
  }
  assert.equal(messageFor('toString'), messageFor('unknown'));
});

test('codes and errors are removed from the address, other parameters stay', () => {
  assert.equal(at('?code=abc&sb_flow_id=x&keep=1').cleanPath, '/app.html?keep=1');
  assert.equal(at('?error=access_denied#error=access_denied&error_description=x').cleanPath, '/app.html');
  assert.equal(at('#section').cleanPath, null);
});

test('a pending calendar request is read only when well formed', () => {
  assert.deepEqual(readPending('{"userId":"u1","year":2026,"other":1}'), { userId: 'u1', year: 2026 });
  assert.equal(readPending('{"userId":1}'), null);
  assert.equal(readPending('nonsense'), null);
  assert.equal(readPending(null), null);
});

test('provider tokens are taken out of the session before it is stored', () => {
  const { value, token } = scrubProviderTokens(
    JSON.stringify({ access_token: 'a', provider_token: 'g', provider_refresh_token: 'r', user: { app_metadata: { providers: [] } } }),
  );
  assert.equal(token, 'g');
  assert.deepEqual(JSON.parse(value), { access_token: 'a', user: { app_metadata: { providers: [] } } });
  assert.deepEqual(scrubProviderTokens('"verifier"'), { value: '"verifier"', token: null });
  assert.deepEqual(scrubProviderTokens('provider_token not json'), { value: 'provider_token not json', token: null });
});

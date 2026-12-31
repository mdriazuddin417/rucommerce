import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractFirebaseAuthCode,
  mapFirebaseAuthError,
  validateEmailPasswordInput,
} from './authErrors';

test('extractFirebaseAuthCode reads code safely from Firebase-like error objects', () => {
  assert.equal(extractFirebaseAuthCode({ code: 'auth/invalid-credential' }), 'auth/invalid-credential');
  assert.equal(extractFirebaseAuthCode(new Error('plain')), '');
  assert.equal(extractFirebaseAuthCode(null), '');
});

test('validateEmailPasswordInput enforces email format, length, and password confirmation', () => {
  assert.equal(validateEmailPasswordInput('signin', 'bad-email', 'secret', '', 'en').ok, false);
  assert.equal(validateEmailPasswordInput('signin', 'shop@example.com', '', '', 'en').ok, false);
  assert.equal(validateEmailPasswordInput('signin', 'shop@example.com', '123', '', 'en').ok, true);

  assert.equal(validateEmailPasswordInput('signup', 'shop@example.com', '12345', '12345', 'en').ok, false);
  assert.equal(validateEmailPasswordInput('signup', 'shop@example.com', '123456', '654321', 'en').ok, false);
  assert.equal(validateEmailPasswordInput('signup', 'shop@example.com', '123456', '123456', 'en').ok, true);

  assert.equal(validateEmailPasswordInput('reset', 'shop@example.com', '', '', 'bn').ok, true);
  assert.equal(validateEmailPasswordInput('reset', 'not-valid', '', '', 'bn').ok, false);
});

test('mapFirebaseAuthError returns clear English and Bangla messages', () => {
  assert.match(
    mapFirebaseAuthError({ code: 'auth/invalid-credential' }, 'en'),
    /Invalid email or password/i
  );
  assert.match(
    mapFirebaseAuthError({ code: 'auth/operation-not-allowed' }, 'en'),
    /Sign-in method/i
  );
  assert.match(
    mapFirebaseAuthError({ code: 'auth/email-already-in-use' }, 'bn'),
    /অ্যাকাউন্ট তৈরি/
  );
  assert.match(
    mapFirebaseAuthError({ code: 'auth/popup-blocked' }, 'en'),
    /popup/i
  );
});

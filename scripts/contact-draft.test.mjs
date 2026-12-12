import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import ts from 'typescript';

const source = await readFile(new URL('../app/contact-draft.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const exports = {};
vm.runInNewContext(compiled, { exports }, { timeout: 1000 });
const { createContactDraft, validateContact, contactLimits, contactTopics } = exports;
const recipient = 'support@example.com';
const input = { name: 'Amit', email: 'person@example.com', topic: 'Product support', message: 'Please help with this typing issue.' };

test('valid contact produces one encoded draft, not a submission', () => {
  const draft = createContactDraft(input, recipient);
  assert.ok(draft.valid);
  const url = new URL(draft.href);
  assert.equal(url.protocol, 'mailto:');
  assert.equal(url.pathname, recipient);
  assert.deepEqual([...url.searchParams.keys()], ['subject', 'body']);
  assert.equal(url.searchParams.get('subject'), 'BhashaYantra Product support — Amit');
  assert.ok(url.searchParams.get('body').endsWith(input.message));
});

test('Hindi, punctuation and body newlines survive encoding without extra headers', () => {
  const values = { ...input, name: 'अमित & मित्र', message: 'हिन्दी टाइपिंग में मदद चाहिए।\nQuestion: a&bcc=someone@example.com #?' };
  const draft = createContactDraft(values, recipient);
  const url = new URL(draft.href);
  assert.equal(url.searchParams.size, 2);
  assert.ok(url.searchParams.get('subject').endsWith(values.name));
  assert.ok(url.searchParams.get('body').endsWith(values.message));
});

test('subject/header controls and malformed Unicode fail before URI encoding', () => {
  for (const field of ['name', 'email', 'topic']) {
    for (const bad of ['\r\nBcc: person@example.com', '\u0000', '\ud800']) {
      const draft = createContactDraft({ ...input, [field]: input[field] + bad }, recipient);
      assert.equal(draft.href, null);
      assert.ok(draft.errors[field]);
    }
  }
  assert.equal(createContactDraft({ ...input, message: input.message + '\ud800' }, recipient).href, null);
});

test('required fields, topic allowlist and email structure are checked', () => {
  const empty = validateContact({ name: '', email: '', topic: '', message: '' });
  assert.equal(Object.keys(empty.errors).length, 4);
  for (const email of ['a@@example.com', 'name@example', 'a b@example.com']) {
    assert.ok(validateContact({ ...input, email }).errors.email);
  }
  assert.ok(validateContact({ ...input, topic: 'Injected topic' }).errors.topic);
  for (const topic of contactTopics) assert.ok(validateContact({ ...input, topic }).valid);
});

test('DOM max-length bypass still fails in validation', () => {
  for (const field of ['name', 'email', 'message']) {
    const value = field === 'email' ? 'x'.repeat(contactLimits.email) + '@example.com' : 'x'.repeat(contactLimits[field] + 1);
    assert.ok(validateContact({ ...input, [field]: value }).errors[field]);
  }
  assert.ok(validateContact({ ...input, message: 'x'.repeat(19) }).errors.message);
  assert.ok(validateContact({ ...input, message: 'x'.repeat(20) }).valid);
  assert.ok(validateContact({ ...input, message: 'ह'.repeat(contactLimits.message) }).valid);
});

test('invalid configured recipient cannot add mailto query parameters', () => {
  for (const value of ['a@example.com?bcc=other@example.com', 'a@example.com\n', 'not-an-address']) {
    assert.throws(() => createContactDraft(input, value), /Invalid configured/);
  }
});

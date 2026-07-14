import { run } from './app';

test('run returns a description', () => {
  expect(run()).toContain('area=');
});

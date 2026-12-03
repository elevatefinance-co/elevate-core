import metadata from '../package.json';
import { ENGINE_VERSION } from '../src/types/result.js';

describe('ENGINE_VERSION', () => {
  it('should identify the distributed rules version on every new computation', () => {
    expect(ENGINE_VERSION).toBe(metadata.version);
  });
});

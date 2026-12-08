import { CraftTestBed } from '@craft-ts/core/testing';
import { beforeAll, beforeEach } from 'vitest';

export const useSnippetHarness = () => {
  beforeAll(() => {});

  beforeEach(() => {
    CraftTestBed.resetTestingModule();
  });
};

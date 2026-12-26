import { craftUnique, createServerFunctionClient } from '@craft-ts/core';
import type { uploadAvatar as ServerUploadAvatar } from './avatar.fn-serveur';

export const uploadAvatar = createServerFunctionClient<
  typeof ServerUploadAvatar
>(craftUnique('demo.upload-avatar'));

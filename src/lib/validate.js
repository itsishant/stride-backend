import { isValidObjectId } from 'mongoose';
import { z } from 'zod';
import { HttpError } from './errors.js';

export const parse = (schema, input) => {
  const result = schema.safeParse(input ?? {});
  if (result.success) return result.data;
  const { fieldErrors, formErrors } = z.flattenError(result.error);
  const fields = Object.fromEntries(Object.entries(fieldErrors).map(([key, messages]) => [key, messages[0]]));
  throw new HttpError(400, Object.values(fields)[0] ?? formErrors[0] ?? 'Check the details and try again.', fields);
};

export const checkId = (req, res, next, id) => {
  if (!isValidObjectId(id)) throw new HttpError(404, 'Not found.');
  next();
};

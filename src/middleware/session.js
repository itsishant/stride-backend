import jwt from 'jsonwebtoken';
import { config, isProduction } from '../config.js';
import { HttpError } from '../lib/errors.js';
import { User } from '../models/User.js';

const COOKIE = 'stride_session';
const WEEK_SECONDS = 7 * 24 * 60 * 60;
const cookieOptions = { httpOnly: true, sameSite: 'lax', secure: isProduction, path: '/' };

export const startSession = (res, user) => {
  const token = jwt.sign({ v: user.tokenVersion }, config.JWT_SECRET, {
    subject: user.id,
    expiresIn: WEEK_SECONDS,
    algorithm: 'HS256',
  });
  res.cookie(COOKIE, token, { ...cookieOptions, maxAge: WEEK_SECONDS * 1000 });
};

export const endSession = (res) => res.clearCookie(COOKIE, cookieOptions);

export const requireUser = async (req, res, next) => {
  let claims;
  try {
    claims = jwt.verify(req.cookies[COOKIE], config.JWT_SECRET, { algorithms: ['HS256'] });
  } catch {
    endSession(res);
    throw new HttpError(401, 'Log in to continue.');
  }
  const user = await User.findById(claims.sub);
  if (!user || user.tokenVersion !== claims.v) {
    endSession(res);
    throw new HttpError(401, 'Log in to continue.');
  }
  req.user = user;
  next();
};

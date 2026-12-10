import { NextFunction, Request, Response } from 'express';
import {
  AdminChangePasswordInput,
  AdminLoginInput,
  DriverProfileInput,
  FcmTokenInput,
  LogoutInput,
  RefreshSessionInput,
  RequestOtpInput,
  VerifyOtpInput,
} from '../models/authSchemas';
import * as authService from '../services/authService';
import {
  clearAdminRefreshCookie,
  getAdminRefreshCookie,
  setAdminRefreshCookie,
} from '../utils/cookies';
import { AppError } from '../utils/errors';

function extractSessionMeta(req: Request, deviceLabel?: string) {
  const ua = req.headers['user-agent'];
  return {
    deviceLabel,
    userAgent: typeof ua === 'string' ? ua : undefined,
    ipAddress: req.ip,
  };
}

export async function requestOtp(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const body = req.body as RequestOtpInput;
    const data = await authService.requestOtp(body.phoneNumber, body.purpose);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function verifyOtp(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const body = req.body as VerifyOtpInput;
    const data = await authService.verifyOtp(
      body.phoneNumber,
      body.otp,
      body.purpose,
      extractSessionMeta(req, body.deviceLabel)
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function refreshSession(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const body = (req.body ?? {}) as RefreshSessionInput;
    const cookieToken = getAdminRefreshCookie(req);
    const token = body.refreshToken || cookieToken;
    if (!token) {
      throw new AppError('Refresh token is required.', 401, 'REFRESH_TOKEN_MISSING');
    }
    const data = await authService.refreshSession(token, extractSessionMeta(req));
    if (cookieToken) {
      setAdminRefreshCookie(res, data.refreshToken);
      res.json({
        success: true,
        data: {
          accessToken: data.accessToken,
          sessionId: data.sessionId,
          cookieMode: true,
        },
      });
      return;
    }
    res.json({ success: true, data });
  } catch (err) {
    if (getAdminRefreshCookie(req)) {
      clearAdminRefreshCookie(res);
    }
    next(err);
  }
}

export async function logout(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const body = req.body as LogoutInput;
    const data = await authService.logoutSession(req.user!.id, req.user!.sessionId, body.allDevices);
    clearAdminRefreshCookie(res);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function logoutAll(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await authService.logoutAllSessions(req.user!.id);
    clearAdminRefreshCookie(res);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function adminLogin(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const body = req.body as AdminLoginInput;
    const data = await authService.adminLogin(
      body.email,
      body.password,
      extractSessionMeta(req, body.deviceLabel)
    );
    setAdminRefreshCookie(res, data.refreshToken);
    res.json({
      success: true,
      data: {
        accessToken: data.accessToken,
        sessionId: data.sessionId,
        admin: data.admin,
        authMode: 'httponly_refresh_cookie',
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function getMe(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await authService.getDriverAccount(req.user!.id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function upsertProfile(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const body = req.body as DriverProfileInput;
    const data = await authService.upsertDriverProfile(req.user!.id, body);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function updateFcmToken(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const body = req.body as FcmTokenInput;
    const data = await authService.updateFcmToken(req.user!.id, body.fcmToken);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function deleteAccount(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await authService.deleteDriverAccount(req.user!.id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function adminAuthPing(req: Request, res: Response): Promise<void> {
  res.json({
    success: true,
    data: {
      adminId: req.user!.id,
      email: req.user!.email,
      phoneNumber: req.user!.phoneNumber,
      role: req.user!.role,
    },
  });
}

export async function listSessions(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await authService.listActiveSessions(req.user!.id, req.user!.sessionId);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function changeAdminPassword(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const body = req.body as AdminChangePasswordInput;
    const data = await authService.changeAdminPassword(
      req.user!.id,
      req.user!.sessionId,
      body.currentPassword,
      body.newPassword
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

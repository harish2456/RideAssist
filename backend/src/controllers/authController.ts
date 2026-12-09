import { NextFunction, Request, Response } from 'express';
import {
  AdminLoginInput,
  DriverProfileInput,
  FcmTokenInput,
  LogoutInput,
  RefreshSessionInput,
  RequestOtpInput,
  VerifyOtpInput,
} from '../models/authSchemas';
import * as authService from '../services/authService';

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
    const body = req.body as RefreshSessionInput;
    const data = await authService.refreshSession(body.refreshToken, extractSessionMeta(req));
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function logout(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const body = req.body as LogoutInput;
    const data = await authService.logoutSession(req.user!.id, req.user!.sessionId, body.allDevices);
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
    res.json({ success: true, data });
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
      role: req.user!.role,
    },
  });
}

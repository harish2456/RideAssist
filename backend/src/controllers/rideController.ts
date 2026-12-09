import { NextFunction, Request, Response } from 'express';
import * as rideService from '../services/rideService';

export async function getPreferences(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await rideService.getRidePreferences(req.user!.id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function updatePreferences(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await rideService.updateRidePreferences(req.user!.id, req.body);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function listPlatforms(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await rideService.listPlatformsForDriver(req.user!.id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function updatePlatformPreference(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const data = await rideService.updatePlatformPreference(
      req.user!.id,
      String(req.params.platformId),
      req.body
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function ingestNotification(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await rideService.ingestRideNotification(req.user!.id, req.body);
    res.status(data.accepted ? 201 : 200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function ingestNotificationBatch(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const body = req.body as { notifications: rideService.IngestRideNotificationInput[] };
    const data = await rideService.ingestRideNotificationBatch(req.user!.id, body.notifications);
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function getActivity(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await rideService.listRideActivity(req.user!.id, {
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      platform: typeof req.query.platform === 'string' ? req.query.platform : undefined,
      fromDate: typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined,
      toDate: typeof req.query.toDate === 'string' ? req.query.toDate : undefined,
      page: typeof req.query.page === 'string' ? Number(req.query.page) : undefined,
      limit: typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function updateActivityStatus(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const body = req.body as { status: 'opened_in_app' | 'driver_marked_completed' | 'driver_dismissed' };
    const data = await rideService.updateRideActivityStatus(
      req.user!.id,
      String(req.params.activityId),
      body.status
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function getAnalytics(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await rideService.getDriverAnalytics(req.user!.id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

import { NextFunction, Request, Response } from 'express';
import * as adminService from '../services/adminService';
import * as paymentService from '../services/paymentService';
import * as supportService from '../services/supportService';

export async function getOverview(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await adminService.getAdminOverview();
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function listDrivers(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await adminService.listDriversForAdmin({
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
      page: typeof req.query.page === 'string' ? Number(req.query.page) : undefined,
      limit: typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function toggleDriverStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const body = req.body as { isActive: boolean };
    const data = await adminService.setDriverActiveStatus(String(req.params.userId), body.isActive);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function listSubscriptions(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await adminService.listSubscriptionsForAdmin({
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      page: typeof req.query.page === 'string' ? Number(req.query.page) : undefined,
      limit: typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function updateSubscription(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await adminService.updateSubscriptionByAdmin(
      String(req.params.subscriptionId),
      req.body
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function listPayments(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await adminService.listPaymentsForAdmin({
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      page: typeof req.query.page === 'string' ? Number(req.query.page) : undefined,
      limit: typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function refundPayment(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const body = req.body as { amountPaise?: number; reason: string };
    const data = await paymentService.initiateAdminRefund(
      String(req.params.transactionId),
      body.amountPaise,
      body.reason
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function listPlatforms(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await adminService.listPlatformsForAdmin();
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function updatePlatform(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await adminService.updatePlatformByAdmin(String(req.params.platformId), req.body);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function listSupportTickets(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const data = await supportService.listAllSupportTicketsForAdmin(status);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function respondSupportTicket(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const data = await supportService.respondToSupportTicket(
      String(req.params.ticketId),
      req.body
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

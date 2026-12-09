import { query } from '../config/database';
import { AppError } from '../utils/errors';

export async function createSupportTicket(
  userId: string,
  input: {
    category: 'billing' | 'permissions' | 'platforms' | 'bug_report' | 'account' | 'general';
    subject: string;
    description: string;
    priority?: 'low' | 'normal' | 'high' | 'urgent';
  }
) {
  const res = await query<{
    id: string;
    category: string;
    subject: string;
    description: string;
    status: string;
    priority: string;
    created_at: Date;
  }>(
    `INSERT INTO support_tickets (user_id, category, subject, description, priority, status)
     VALUES ($1, $2, $3, $4, $5, 'open')
     RETURNING id, category, subject, description, status, priority, created_at`,
    [userId, input.category, input.subject, input.description, input.priority ?? 'normal']
  );

  const row = res.rows[0];
  return {
    id: row.id,
    category: row.category,
    subject: row.subject,
    description: row.description,
    status: row.status,
    priority: row.priority,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export async function listDriverSupportTickets(userId: string) {
  const res = await query<{
    id: string;
    category: string;
    subject: string;
    description: string;
    status: string;
    priority: string;
    admin_response: string | null;
    resolved_at: Date | null;
    created_at: Date;
  }>(
    `SELECT id, category, subject, description, status, priority, admin_response, resolved_at, created_at
     FROM support_tickets
     WHERE user_id = $1
     ORDER BY created_at DESC
     LIMIT 50`,
    [userId]
  );

  return res.rows.map((r) => ({
    id: r.id,
    category: r.category,
    subject: r.subject,
    description: r.description,
    status: r.status,
    priority: r.priority,
    adminResponse: r.admin_response,
    resolvedAt: r.resolved_at ? new Date(r.resolved_at).toISOString() : null,
    createdAt: new Date(r.created_at).toISOString(),
  }));
}

export async function getDriverSupportTicket(userId: string, ticketId: string) {
  const res = await query<{
    id: string;
    category: string;
    subject: string;
    description: string;
    status: string;
    priority: string;
    admin_response: string | null;
    resolved_at: Date | null;
    created_at: Date;
  }>(
    `SELECT id, category, subject, description, status, priority, admin_response, resolved_at, created_at
     FROM support_tickets
     WHERE id = $1 AND user_id = $2
     LIMIT 1`,
    [ticketId, userId]
  );

  const r = res.rows[0];
  if (!r) {
    throw new AppError('Support ticket not found.', 404, 'TICKET_NOT_FOUND');
  }

  return {
    id: r.id,
    category: r.category,
    subject: r.subject,
    description: r.description,
    status: r.status,
    priority: r.priority,
    adminResponse: r.admin_response,
    resolvedAt: r.resolved_at ? new Date(r.resolved_at).toISOString() : null,
    createdAt: new Date(r.created_at).toISOString(),
  };
}

export async function listAllSupportTicketsForAdmin(statusFilter?: string) {
  const params: unknown[] = [];
  let where = '';
  if (statusFilter && statusFilter !== 'all') {
    params.push(statusFilter);
    where = 'WHERE st.status = $1';
  }

  const res = await query<{
    id: string;
    user_id: string;
    phone_number: string;
    full_name: string | null;
    category: string;
    subject: string;
    description: string;
    status: string;
    priority: string;
    admin_response: string | null;
    resolved_at: Date | null;
    created_at: Date;
  }>(
    `SELECT st.id, st.user_id, u.phone_number, dp.full_name,
            st.category, st.subject, st.description, st.status, st.priority,
            st.admin_response, st.resolved_at, st.created_at
     FROM support_tickets st
     JOIN users u ON u.id = st.user_id
     LEFT JOIN driver_profiles dp ON dp.user_id = st.user_id
     ${where}
     ORDER BY st.created_at DESC
     LIMIT 200`,
    params
  );

  return res.rows.map((r) => ({
    id: r.id,
    userId: r.user_id,
    phoneNumber: r.phone_number,
    driverName: r.full_name ?? 'Profile Incomplete',
    category: r.category,
    subject: r.subject,
    description: r.description,
    status: r.status,
    priority: r.priority,
    adminResponse: r.admin_response,
    resolvedAt: r.resolved_at ? new Date(r.resolved_at).toISOString() : null,
    createdAt: new Date(r.created_at).toISOString(),
  }));
}

export async function respondToSupportTicket(
  ticketId: string,
  input: { status: 'open' | 'in_progress' | 'resolved' | 'closed'; adminResponse: string }
) {
  const isResolved = input.status === 'resolved' || input.status === 'closed';
  const res = await query<{ id: string; status: string }>(
    `UPDATE support_tickets
     SET status = $1,
         admin_response = $2,
         resolved_at = CASE WHEN $3 THEN NOW() ELSE resolved_at END,
         updated_at = NOW()
     WHERE id = $4
     RETURNING id, status`,
    [input.status, input.adminResponse, isResolved, ticketId]
  );

  if (res.rows.length === 0) {
    throw new AppError('Support ticket not found.', 404, 'TICKET_NOT_FOUND');
  }

  return {
    id: res.rows[0].id,
    status: res.rows[0].status,
    adminResponse: input.adminResponse,
  };
}

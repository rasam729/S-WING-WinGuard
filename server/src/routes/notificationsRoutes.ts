/**
 * Notifications Routes
 * Handles citizen notifications about report status
 */

import { Router, Request, Response } from 'express';
import pool from '../config/postgres';

const router = Router();

// Socket.io instance will be set by server
let io: any = null;

export function setNotificationSocketIO(socketIO: any) {
  io = socketIO;
}

/**
 * GET /api/notifications
 * Get all notifications for a user (by report IDs or all)
 */
router.get('/notifications', async (req: Request, res: Response) => {
  try {
    const { report_id, unread_only } = req.query;
    
    let query = `
      SELECT 
        n.notification_id,
        n.user_id,
        n.report_id,
        n.message,
        n.type,
        n.sent_at,
        n.read_at,
        r.category,
        r.status as report_status
      FROM notifications n
      LEFT JOIN reports r ON n.report_id = r.report_id
      WHERE 1=1
    `;
    
    const params: any[] = [];
    let paramCount = 1;
    
    if (report_id) {
      query += ` AND n.report_id = $${paramCount}`;
      params.push(report_id);
      paramCount++;
    }
    
    if (unread_only === 'true') {
      query += ` AND n.read_at IS NULL`;
    }
    
    query += ` ORDER BY n.sent_at DESC LIMIT 50`;
    
    const result = await pool.query(query, params);
    
    res.json({
      success: true,
      count: result.rows.length,
      data: result.rows
    });
  } catch (error: any) {
    console.error('Error fetching notifications:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch notifications',
      message: error.message
    });
  }
});

/**
 * PATCH /api/notifications/:id/read
 * PUT /api/notifications/:id/read (alias for compatibility)
 * Mark notification as read
 */
router.patch('/notifications/:id/read', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    
    const result = await pool.query(
      'UPDATE notifications SET read_at = NOW() WHERE notification_id = $1 RETURNING *',
      [id]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Notification not found'
      });
    }
    
    res.json({
      success: true,
      message: 'Notification marked as read',
      data: result.rows[0]
    });
  } catch (error: any) {
    console.error('Error marking notification as read:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to mark notification as read',
      message: error.message
    });
  }
});

// Alias for PUT method
router.put('/notifications/:id/read', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    
    const result = await pool.query(
      'UPDATE notifications SET read_at = NOW() WHERE notification_id = $1 RETURNING *',
      [id]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Notification not found'
      });
    }
    
    res.json({
      success: true,
      message: 'Notification marked as read',
      data: result.rows[0]
    });
  } catch (error: any) {
    console.error('Error marking notification as read:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to mark notification as read',
      message: error.message
    });
  }
});

/**
 * POST /api/notifications
 * Create a new notification
 */
router.post('/notifications', async (req: Request, res: Response) => {
  try {
    const { user_id, report_id, message, type } = req.body;
    
    const result = await pool.query(
      `INSERT INTO notifications (user_id, report_id, message, type, sent_at)
       VALUES ($1, $2, $3, $4, NOW())
       RETURNING *`,
      [user_id, report_id || null, message, type || 'info']
    );
    
    // Emit Socket.io event for real-time notification
    if (io) {
      io.emit('new-notification', {
        notification: result.rows[0],
        message: 'New notification received'
      });
      console.log('📡 Broadcasted new notification:', result.rows[0].notification_id);
    }
    
    res.json({
      success: true,
      message: 'Notification created',
      data: result.rows[0]
    });
  } catch (error: any) {
    console.error('Error creating notification:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to create notification',
      message: error.message
    });
  }
});

/**
 * DELETE /api/notifications/:id
 * Delete a notification
 */
router.delete('/notifications/:id', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    
    const result = await pool.query(
      'DELETE FROM notifications WHERE notification_id = $1 RETURNING *',
      [id]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Notification not found'
      });
    }
    
    res.json({
      success: true,
      message: 'Notification deleted',
      data: result.rows[0]
    });
  } catch (error: any) {
    console.error('Error deleting notification:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to delete notification',
      message: error.message
    });
  }
});

/**
 * GET /api/notifications/report/:reportId
 * Get notifications for a specific report
 */
router.get('/notifications/report/:reportId', async (req: Request, res: Response) => {
  try {
    const { reportId } = req.params;
    
    const result = await pool.query(`
      SELECT 
        n.*,
        r.category,
        r.status as report_status,
        r.estimated_fix_date,
        r.actual_fix_date
      FROM notifications n
      JOIN reports r ON n.report_id = r.report_id
      WHERE n.report_id = $1
      ORDER BY n.sent_at DESC
    `, [reportId]);
    
    res.json({
      success: true,
      count: result.rows.length,
      data: result.rows
    });
  } catch (error: any) {
    console.error('Error fetching report notifications:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch report notifications',
      message: error.message
    });
  }
});

export default router;

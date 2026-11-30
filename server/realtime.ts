import { Response } from 'express';

export interface RealtimeEvent {
  type:
    | 'assignment:created'
    | 'assignment:updated'
    | 'assignment:deleted'
    | 'checklist:created'
    | 'checklist:updated'
    | 'checklist:deleted'
    | 'equipment:created'
    | 'equipment:updated'
    | 'equipment:deleted'
    | 'cas:created'
    | 'cas:updated'
    | 'cas:deleted'
    | 'cas:batch_deleted'
    | 'cas:batch_updated'
    | 'user:created'
    | 'user:updated'
    | 'user:deleted'
    | 'project:created'
    | 'project:updated'
    | 'project:deleted'
    | 'execution:started'
    | 'execution:submitted'
    | 'execution:deleted'
    | 'approval:decided'
    | 'approval:deleted'
    | 'twr:uploaded'
    | 'twr:updated'
    | 'document:created'
    | 'document:updated'
    | 'document:replaced'
    | 'document:deleted'
    | 'drive:synced'
    | 'history:updated'
    | 'notification:created'
    | 'settings:user_updated'
    | 'settings:system_updated'
    | 'system:sync';
  data: any;
  timestamp: string;
}

class RealtimeHub {
  private clients: Set<Response> = new Set();

  public subscribe(res: Response) {
    this.clients.add(res);

    // Keep connection alive with a comment every 20s
    const keepAlive = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch (err) {
        clearInterval(keepAlive);
        this.clients.delete(res);
      }
    }, 20000);

    res.on('close', () => {
      clearInterval(keepAlive);
      this.clients.delete(res);
    });
  }

  public broadcast(type: RealtimeEvent['type'], data: any) {
    const payload = JSON.stringify({
      type,
      data,
      timestamp: new Date().toISOString(),
    });

    for (const client of this.clients) {
      try {
        client.write(`event: mep_event\ndata: ${payload}\n\n`);
      } catch (err) {
        this.clients.delete(client);
      }
    }
  }

  public getClientCount(): number {
    return this.clients.size;
  }
}

export const realtimeHub = new RealtimeHub();

import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import AiUserEventsService from "../../../../services/ai-user-events";

export const POST = async (
  req: MedusaRequest,
  res: MedusaResponse
) => {
  let aiUserEventsService: any;
  try {
    aiUserEventsService = req.scope.resolve("aiUserEventsService");
  } catch {
    aiUserEventsService = new AiUserEventsService({}, { projectId: process.env.GOOGLE_CLOUD_PROJECT_ID || "demo-project" } as any);
  }
  const body = (req.body || {}) as any;
  const userEvent = body.userEvent || body;

  if (!userEvent || !userEvent.eventType) {
    return res.status(400).json({ error: "Missing required parameter: userEvent with eventType" });
  }

  // Resolve visitorId if not explicitly provided
  if (!userEvent.visitorId) {
    const cookieVid = req.cookies?.["_medusa_vid"] || req.cookies?.["_medusa_cache_id"];
    const headerVid = req.headers["x-visitor-id"] as string | undefined;
    if (cookieVid || headerVid) {
      userEvent.visitorId = cookieVid || headerVid;
    }
  }

  // Resolve authenticated customer userId if not explicitly provided
  const actorId = (req as any).auth_context?.actor_id || (req as any).user?.customer_id;
  if (actorId && (!userEvent.userInfo || !userEvent.userInfo.userId)) {
    userEvent.userInfo = {
      ...(userEvent.userInfo || {}),
      userId: actorId,
    };
  }

  try {
    const result = await aiUserEventsService.writeUserEvent(userEvent);
    console.log(`[Google Retail API] Recorded "${userEvent.eventType}" (visitor: ${userEvent.visitorId})`);
    res.status(200).json(result);
  } catch (err: any) {
    console.error(`[Google Retail API] Failed to record "${userEvent.eventType}":`, err.message);
    res.status(500).json({ error: err.message });
  }
};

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

  try {
    const result = await aiUserEventsService.writeUserEvent(userEvent);
    res.status(200).json(result);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
};

import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";

export const POST = async (
  req: MedusaRequest,
  res: MedusaResponse
) => {
  const aiUserEventsService = req.scope.resolve("aiUserEventsService") as any;
  const { userEvent } = req.body as any;

  if (!userEvent) {
    return res.status(400).json({ error: "Missing required parameter: userEvent" });
  }

  try {
    const result = await aiUserEventsService.writeUserEvent(userEvent);
    res.status(200).json(result);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
};

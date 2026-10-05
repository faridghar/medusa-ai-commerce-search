import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import AiRecommendationsService from "../../../../services/ai-recommendations";

export const POST = async (
  req: MedusaRequest,
  res: MedusaResponse
) => {
  let aiRecommendationsService: any;
  try {
    aiRecommendationsService = req.scope.resolve("aiRecommendationsService");
  } catch {
    aiRecommendationsService = new AiRecommendationsService({}, { projectId: process.env.GOOGLE_CLOUD_PROJECT_ID || "demo-project" } as any);
  }
  const { servingConfig, userEvent } = (req.body || {}) as any;

  if (!servingConfig || !userEvent) {
    return res.status(400).json({ error: "Missing required parameters: servingConfig, userEvent" });
  }

  try {
    const recommendations = await aiRecommendationsService.getRecommendations(servingConfig, userEvent);
    res.status(200).json(recommendations);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
};

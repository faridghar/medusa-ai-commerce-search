import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";

export const POST = async (
  req: MedusaRequest,
  res: MedusaResponse
) => {
  const aiRecommendationsService = req.scope.resolve("aiRecommendationsService") as any;
  const { servingConfig, userEvent } = req.body as any;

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

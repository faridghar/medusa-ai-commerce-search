import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { initialCatalogImportWorkflow } from "../../../../../workflows/catalog-import";

export const POST = async (
  req: MedusaRequest,
  res: MedusaResponse
) => {
  try {
    const { result } = await initialCatalogImportWorkflow(req.scope).run({});
    res.status(200).json(result);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
};

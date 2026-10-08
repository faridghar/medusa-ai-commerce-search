import { defineRouteConfig } from "@medusajs/admin-sdk";
import { Container, Heading, Text, Table, Select, Button, toast, Badge } from "@medusajs/ui";
import { useEffect, useState } from "react";

export const config = defineRouteConfig({
  label: "AI Search Mapping"
});

export default function AiSearchMappingSettings() {
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [availableOptions, setAvailableOptions] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    fetch("/admin/ai-search/options-mapping")
      .then((res) => res.json())
      .then((data) => {
        setMapping(data.mapping || {});
        setAvailableOptions(data.available_options || []);
        setIsLoading(false);
      })
      .catch((err) => {
        toast.error("Failed to fetch mapping");
        setIsLoading(false);
      });
  }, []);

  const handleChange = (option: string, value: string) => {
    setMapping((prev: Record<string, string>) => ({ ...prev, [option]: value }));
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      const res = await fetch("/admin/ai-search/options-mapping", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mapping })
      });
      if (!res.ok) throw new Error("Failed to save");
      toast.success("Mapping saved successfully");
    } catch (error) {
      toast.error("An error occurred while saving the mapping");
    } finally {
      setIsSaving(false);
    }
  };

  const SYSTEM_ATTRIBUTES = [
    { value: "sizes", label: "Size (sizes)" },
    { value: "colorInfo", label: "Color (colorInfo)" },
    { value: "materials", label: "Material (materials)" },
    { value: "patterns", label: "Pattern (patterns)" },
    { value: "conditions", label: "Condition (conditions)" },
    { value: "brands", label: "Brand (brands)" },
  ];

  return (
    <Container className="p-8">
      <Heading className="mb-2 text-xl font-semibold">AI Search Options Mapping</Heading>
      <Text className="text-ui-fg-subtle mb-6">
        Map your product options to standard Google Retail API system attributes, custom attributes, or ignore them.
      </Text>

      {isLoading ? (
        <Text>Loading...</Text>
      ) : (
        <>
          <Table>
            <Table.Header>
              <Table.Row>
                <Table.HeaderCell>Medusa Option</Table.HeaderCell>
                <Table.HeaderCell>Target Attribute</Table.HeaderCell>
              </Table.Row>
            </Table.Header>
            <Table.Body>
              {availableOptions.length === 0 ? (
                <Table.Row>
                  <Table.Cell>
                    <Text className="text-ui-fg-muted text-center py-4">No product options found in the store.</Text>
                  </Table.Cell>
                  <Table.Cell></Table.Cell>
                </Table.Row>
              ) : (
                availableOptions.map((opt: string) => (
                  <Table.Row key={opt}>
                    <Table.Cell>
                      <Badge>{opt}</Badge>
                    </Table.Cell>
                    <Table.Cell>
                      <Select 
                        value={mapping[opt] || (opt === "size" ? "sizes" : opt === "color" ? "colorInfo" : opt === "material" ? "materials" : `attributes.${opt}`)} 
                        onValueChange={(val) => handleChange(opt, val)}
                      >
                        <Select.Trigger>
                          <Select.Value />
                        </Select.Trigger>
                        <Select.Content className="max-h-[350px]">
                          <Select.Item value="ignore">
                            Ignore / Exclude
                          </Select.Item>
                          <Select.Separator />
                          <Select.Group>
                            <Select.Label>System Attributes</Select.Label>
                            {SYSTEM_ATTRIBUTES.map((target) => (
                              <Select.Item key={target.value} value={target.value}>
                                {target.label}
                              </Select.Item>
                            ))}
                          </Select.Group>
                          <Select.Separator />
                          <Select.Group>
                            <Select.Label>Custom Attribute</Select.Label>
                            <Select.Item value={`attributes.${opt}`}>
                              Custom Attribute (attributes.{opt})
                            </Select.Item>
                          </Select.Group>
                        </Select.Content>
                      </Select>
                    </Table.Cell>
                  </Table.Row>
                ))
              )}
            </Table.Body>
          </Table>

          <div className="flex justify-end mt-6">
            <Button variant="primary" onClick={handleSave} isLoading={isSaving}>
              Save Mapping
            </Button>
          </div>
        </>
      )}
    </Container>
  );
}

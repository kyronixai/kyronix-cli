import fs from "node:fs/promises";
import YAML from "yaml";
import type { CreateToolInput } from "./api.js";

export interface AgentToolParameterSpec {
  type?: string;
  description?: string;
  required?: boolean;
}

export interface AgentToolSpec {
  name: string;
  description?: string;
  parameters?: Record<string, AgentToolParameterSpec>;
  disabled?: boolean;
}

export interface AgentYamlSpec {
  name: string;
  description?: string;
  tools: AgentToolSpec[];
}

export function parseAgentYaml(raw: string): AgentYamlSpec {
  const doc = YAML.parse(raw) as unknown;
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) {
    throw new Error("Invalid agent.yml: expected a YAML mapping at the root.");
  }

  const record = doc as Record<string, unknown>;
  if (typeof record.name !== "string" || record.name.trim() === "") {
    throw new Error("Invalid agent.yml: 'name' must be a non-empty string.");
  }

  let description: string | undefined;
  if (record.description !== undefined) {
    if (typeof record.description !== "string") {
      throw new Error("Invalid agent.yml: 'description' must be a string.");
    }
    description = record.description.trim();
  }

  const tools: AgentToolSpec[] = [];
  if (record.tools !== undefined) {
    if (!Array.isArray(record.tools)) {
      throw new Error("Invalid agent.yml: 'tools' must be a list.");
    }
    for (let i = 0; i < record.tools.length; i += 1) {
      const item = record.tools[i];
      if (!item || typeof item !== "object" || Array.isArray(item)) {
        throw new Error(`Invalid agent.yml: tools[${i}] must be a mapping.`);
      }
      const toolRec = item as Record<string, unknown>;
      if (typeof toolRec.name !== "string" || toolRec.name.trim() === "") {
        throw new Error(`Invalid agent.yml: tools[${i}].name must be a non-empty string.`);
      }
      if (toolRec.description !== undefined && typeof toolRec.description !== "string") {
        throw new Error(`Invalid agent.yml: tools[${i}].description must be a string.`);
      }
      if (
        toolRec.parameters !== undefined &&
        (typeof toolRec.parameters !== "object" ||
          toolRec.parameters === null ||
          Array.isArray(toolRec.parameters))
      ) {
        throw new Error(`Invalid agent.yml: tools[${i}].parameters must be a mapping.`);
      }

      tools.push({
        name: toolRec.name.trim(),
        description:
          typeof toolRec.description === "string" ? toolRec.description.trim() : undefined,
        parameters: toolRec.parameters as Record<string, AgentToolParameterSpec> | undefined,
        disabled: Boolean(toolRec.disabled),
      });
    }
  }

  return {
    name: record.name.trim(),
    description,
    tools,
  };
}

export async function readAgentYamlFile(filePath: string): Promise<AgentYamlSpec> {
  const raw = await fs.readFile(filePath, "utf8");
  return parseAgentYaml(raw);
}

export function toCreateToolInputs(spec: AgentYamlSpec): CreateToolInput[] {
  return spec.tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    params: Object.keys(tool.parameters ?? {}),
    disabled: Boolean(tool.disabled),
    isBuiltin: false,
  }));
}

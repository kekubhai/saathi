import { tools, languages } from "../services/policy";
import schema from "../../api/internal/providers/plan.json";
test("provider and local registries agree", () => {
  expect(schema.properties.tool.enum).toEqual(tools);
  expect(new Set(schema.properties.language.enum)).toEqual(new Set(languages));
});

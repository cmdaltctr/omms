import type { FormEvent } from "react";
import { Plus } from "lucide-react";
import { Button } from "$lib/components/ui/button";
import { Input } from "$lib/components/ui/input";
import { Label } from "$lib/components/ui/label";
import { Select } from "$lib/components/ui/select";
import { Textarea } from "$lib/components/ui/textarea";
import { useI18n } from "$lib/i18n";
import { MEMORY_TYPES } from "$lib/memory-types";
import type { TagInfo } from "$lib/types";

interface AddMemorySectionProps {
  tags: TagInfo[];
  addTag: string;
  setAddTag: (value: string) => void;
  addType: string;
  setAddType: (value: string) => void;
  addTags: string;
  setAddTags: (value: string) => void;
  addContent: string;
  setAddContent: (value: string) => void;
  onSubmit: (event: FormEvent) => void;
}

export function AddMemorySection(props: AddMemorySectionProps) {
  const { t } = useI18n();
  return (
    <form className="space-y-3" onSubmit={props.onSubmit}>
      <div className="grid gap-3 md:grid-cols-3">
        <div className="space-y-1">
          <Label htmlFor="add-tag">{t("label-tag")}</Label>
          <Select
            id="add-tag"
            required
            className="w-full"
            value={props.addTag}
            onChange={(e) => props.setAddTag(e.target.value)}
          >
            <option value="">{t("opt-select-tag")}</option>
            {props.tags.map((tag) => (
              <option key={tag.tag} value={tag.tag}>
                {tag.displayName || tag.tag}
              </option>
            ))}
          </Select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="add-type">{t("label-type")}</Label>
          <Select
            id="add-type"
            className="w-full"
            value={props.addType}
            onChange={(e) => props.setAddType(e.target.value)}
          >
            {MEMORY_TYPES.map((type) => (
              <option key={type || "other"} value={type}>
                {t(type ? `opt-${type}` : "opt-other")}
              </option>
            ))}
          </Select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="add-tags">{t("label-tags")}</Label>
          <Input
            id="add-tags"
            placeholder={t("placeholder-tags")}
            value={props.addTags}
            onChange={(e) => props.setAddTags(e.target.value)}
          />
        </div>
      </div>
      <div className="space-y-1">
        <Label htmlFor="add-content">{t("label-content")}</Label>
        <Textarea
          id="add-content"
          rows={4}
          required
          placeholder={t("placeholder-content")}
          value={props.addContent}
          onChange={(e) => props.setAddContent(e.target.value)}
        />
      </div>
      <Button type="submit">
        <Plus className="size-3.5" />
        {t("btn-add-memory")}
      </Button>
    </form>
  );
}

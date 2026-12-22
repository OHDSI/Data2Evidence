import React, { CSSProperties, FC, useMemo } from "react";
import ArrowUpwardIcon from "@mui/icons-material/ArrowUpward";
import ArrowDownwardIcon from "@mui/icons-material/ArrowDownward";
import DragIndicatorIcon from "@mui/icons-material/DragIndicator";
import {
  DndContext,
  closestCenter,
  PointerSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  verticalListSortingStrategy,
  useSortable,
  arrayMove,
  sortableKeyboardCoordinates,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { IconButton, Switch, Table, TableBody, TableCell, TableHead, TableRow, TextField } from "ui-react";
import { useTranslation } from "../../../contexts";
import { i18nKeys } from "../../../contexts/app-context/states";
import "./CustomFooterLinks.scss";

export interface FooterLink {
  id: string;
  show: boolean;
  text: string;
  url: string;
}

const MAX_LINKS = 5;
const VERSION_LABEL = `Data2Evidence ${typeof __D2E_VERSION__ !== "undefined" ? __D2E_VERSION__ : ""}`.trim();

const DEFAULT_LINKS: Omit<FooterLink, "id">[] = [
  { show: true, text: "Documentation", url: "https://data2evidence.org/docs/getting_started/" },
  { show: true, text: "Slack", url: "https://data2evidence.slack.com/ssb/redirect" },
  { show: true, text: "GitHub", url: "https://github.com/OHDSI/Data2Evidence" },
];

const normalizeLinks = (links: Partial<FooterLink>[]): FooterLink[] =>
  Array.from({ length: MAX_LINKS }, (_, i) => {
    const link = links[i];
    return {
      id: link?.id || String(i + 1),
      show: !!link?.show,
      text: typeof link?.text === "string" ? link.text : "",
      url: typeof link?.url === "string" ? link.url : "",
    };
  });

export const parseFooterLinks = (value: string): FooterLink[] => {
  if (!value) return normalizeLinks(DEFAULT_LINKS);
  try {
    const parsed = JSON.parse(value);
    return normalizeLinks(Array.isArray(parsed) ? parsed : []);
  } catch {
    return normalizeLinks([]);
  }
};

export const isValidFooterUrl = (url: string) => !url || /^https?:\/\/\S+$/i.test(url.trim());

interface SortableLinkRowProps {
  link: FooterLink;
  index: number;
  isFirst: boolean;
  isLast: boolean;
  onChange: (changes: Partial<FooterLink>) => void;
  onMove: (offset: number) => void;
}

const SortableLinkRow: FC<SortableLinkRowProps> = ({ link, index, isFirst, isLast, onChange, onMove }) => {
  const { getText } = useTranslation();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: link.id });
  const style: CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : undefined,
    position: isDragging ? "relative" : undefined,
    zIndex: isDragging ? 1 : undefined,
  };
  const urlValid = isValidFooterUrl(link.url);

  return (
    <TableRow
      ref={setNodeRef}
      style={style}
      className={`custom-footer-links__row${link.show ? "" : " custom-footer-links__row--hidden"}`}
    >
      <TableCell
        className="custom-footer-links__drag"
        aria-label={getText(i18nKeys.CUSTOM_FOOTER_LINKS__REORDER)}
        {...attributes}
        {...listeners}
      >
        <DragIndicatorIcon />
      </TableCell>
      <TableCell className="custom-footer-links__index">{index + 1}</TableCell>
      <TableCell className="custom-footer-links__show">
        <Switch
          checked={link.show}
          ariaLabel={getText(i18nKeys.CUSTOM_FOOTER_LINKS__SHOW)}
          onChange={(show) => onChange({ show })}
        />
      </TableCell>
      <TableCell className="custom-footer-links__field custom-footer-links__text">
        <TextField
          value={link.text}
          label={getText(i18nKeys.CUSTOM_FOOTER_LINKS__DISPLAY_TEXT)}
          hideDetails
          fullWidth
          onChange={(text) => onChange({ text })}
        />
      </TableCell>
      <TableCell className="custom-footer-links__field">
        <TextField
          value={link.url}
          label={getText(i18nKeys.CUSTOM_FOOTER_LINKS__URL)}
          hideDetails="auto"
          fullWidth
          errorMessages={urlValid ? undefined : getText(i18nKeys.CUSTOM_FOOTER_LINKS__INVALID_URL)}
          onChange={(url) => onChange({ url })}
        />
      </TableCell>
      <TableCell className="custom-footer-links__position">
        <div className="custom-footer-links__position-buttons">
          <IconButton
            size="sm"
            icon={<ArrowUpwardIcon />}
            ariaLabel={getText(i18nKeys.CUSTOM_FOOTER_LINKS__MOVE_UP)}
            disabled={isFirst}
            onClick={() => onMove(-1)}
          />
          <IconButton
            size="sm"
            icon={<ArrowDownwardIcon />}
            ariaLabel={getText(i18nKeys.CUSTOM_FOOTER_LINKS__MOVE_DOWN)}
            disabled={isLast}
            onClick={() => onMove(1)}
          />
        </div>
      </TableCell>
    </TableRow>
  );
};

interface CustomFooterLinksProps {
  value: string;
  onChange: (value: string) => void;
}

export const CustomFooterLinks: FC<CustomFooterLinksProps> = ({ value, onChange }) => {
  const { getText } = useTranslation();
  const links = useMemo(() => parseFooterLinks(value), [value]);
  const visibleLinks = links.filter((link) => link.show && link.text.trim());

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const commit = (next: FooterLink[]) => onChange(JSON.stringify(next));

  const handleRowChange = (index: number, changes: Partial<FooterLink>) =>
    commit(links.map((link, i) => (i === index ? { ...link, ...changes } : link)));

  const handleMove = (index: number, offset: number) => commit(arrayMove(links, index, index + offset));

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const oldIndex = links.findIndex((link) => link.id === active.id);
    const newIndex = links.findIndex((link) => link.id === over.id);
    commit(arrayMove(links, oldIndex, newIndex));
  };

  return (
    <div className="custom-footer-links">
      <p className="custom-footer-links__helper">{getText(i18nKeys.CUSTOM_FOOTER_LINKS__HELPER)}</p>

      <div className="custom-footer-links__preview">
        <span>{VERSION_LABEL}</span>
        <span className="custom-footer-links__preview-links">
          {visibleLinks.map((link, i) => (
            <React.Fragment key={link.id}>
              {i > 0 && (
                <span className="custom-footer-links__preview-sep" aria-hidden="true">
                  •
                </span>
              )}
              <span>{link.text}</span>
            </React.Fragment>
          ))}
        </span>
      </div>

      <Table className="custom-footer-links__table">
        <TableHead>
          <TableRow>
            <TableCell header className="custom-footer-links__drag" />
            <TableCell header className="custom-footer-links__index" />
            <TableCell header className="custom-footer-links__show">
              {getText(i18nKeys.CUSTOM_FOOTER_LINKS__SHOW)}
            </TableCell>
            <TableCell header className="custom-footer-links__text">
              {getText(i18nKeys.CUSTOM_FOOTER_LINKS__DISPLAY_TEXT)}
            </TableCell>
            <TableCell header>{getText(i18nKeys.CUSTOM_FOOTER_LINKS__URL)}</TableCell>
            <TableCell header className="custom-footer-links__position">
              {getText(i18nKeys.CUSTOM_FOOTER_LINKS__POSITION)}
            </TableCell>
          </TableRow>
        </TableHead>
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
          <SortableContext items={links.map((link) => link.id)} strategy={verticalListSortingStrategy}>
            <TableBody>
              {links.map((link, index) => (
                <SortableLinkRow
                  key={link.id}
                  link={link}
                  index={index}
                  isFirst={index === 0}
                  isLast={index === links.length - 1}
                  onChange={(changes) => handleRowChange(index, changes)}
                  onMove={(offset) => handleMove(index, offset)}
                />
              ))}
            </TableBody>
          </SortableContext>
        </DndContext>
      </Table>

      <p className="custom-footer-links__note">{getText(i18nKeys.CUSTOM_FOOTER_LINKS__NOTE)}</p>
    </div>
  );
};

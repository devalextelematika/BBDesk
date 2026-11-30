import { Markdown } from "@get-bb/plugin-sdk/app";
import type { ResultRecord } from "../results-contract";
import type { Translator } from "../i18n";
import { ProgressView, StagesView } from "./result-indicators";
export const webviewPolicy = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: https: http:; font-src data:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
export function ResultContent({ row, tr }: { row: ResultRecord; tr: Translator }) {
  const content = row.content;
  if (content.type === "progress") return <ProgressView content={content} updatedAt={row.updatedAt} tr={tr}/>;
  if (content.type === "stages") return <StagesView content={content} updatedAt={row.updatedAt} tr={tr}/>;
  if (content.type === "markdown") return <Markdown content={content.text}/>;
  if (content.type === "mermaid") return <Markdown content={"```mermaid\n" + content.text + "\n```"}/>;
  if (content.type === "table") return <table><thead><tr>{content.columns.map((column, index) => <th scope="col" key={index}>{column}</th>)}</tr></thead><tbody>{content.rows.map((cells, index) => <tr key={index}>{cells.map((cell, index) => <td key={index}>{cell === null ? "" : String(cell)}</td>)}</tr>)}</tbody></table>;
  if (content.type === "image") return <a href={content.url} target="_blank" rel="noopener noreferrer"><img src={content.url} alt={content.alt} loading="lazy" referrerPolicy="no-referrer"/></a>;
  if (content.type === "artifact") return <><p>{content.description}</p><a href={content.url} target="_blank" rel="noopener noreferrer">{row.title}</a></>;
  return <iframe title={row.title} sandbox="allow-scripts" referrerPolicy="no-referrer" srcDoc={'<!doctype html><meta http-equiv="Content-Security-Policy" content="' + webviewPolicy + '"><meta name="viewport" content="width=device-width,initial-scale=1">' + content.html}/>;
}

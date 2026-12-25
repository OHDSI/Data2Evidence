// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { FileUpload } from "../components/FileUpload";
import { FileUploadItem } from "../components/FileUploadItem";
import { fileMatchesAccept } from "../components/fileAccept";

afterEach(cleanup);

const file = (name: string, type = "") => new File(["x"], name, { type });

describe("fileMatchesAccept", () => {
  it("accepts everything when accept is empty", () => {
    expect(fileMatchesAccept(file("a.ppt"))).toBe(true);
    expect(fileMatchesAccept(file("a.ppt"), "")).toBe(true);
  });

  it("matches extensions case-insensitively", () => {
    expect(fileMatchesAccept(file("Data.CSV"), ".csv")).toBe(true);
    expect(fileMatchesAccept(file("data.csv.txt"), ".csv")).toBe(false);
  });

  it("matches MIME types and wildcards", () => {
    expect(fileMatchesAccept(file("a", "text/csv"), "text/csv")).toBe(true);
    expect(fileMatchesAccept(file("a", "text/plain"), "text/*")).toBe(true);
    expect(fileMatchesAccept(file("a", "image/png"), "text/*")).toBe(false);
  });

  it("accepts a file that matches any token in the list", () => {
    expect(fileMatchesAccept(file("a.json"), ".csv, .json")).toBe(true);
  });
});

describe("FileUpload", () => {
  function drop(target: Element, files: File[]) {
    fireEvent.drop(target, { dataTransfer: { files } });
  }

  it("rejects dropped files that don't match accept, which the picker can't filter", () => {
    const onFilesSelected = vi.fn();
    const onFilesRejected = vi.fn();
    const { container } = render(
      <FileUpload accept=".csv" onFilesSelected={onFilesSelected} onFilesRejected={onFilesRejected} />,
    );
    const bad = file("slides.ppt");
    drop(container.querySelector(".d2e-file-upload")!, [bad]);

    expect(onFilesSelected).not.toHaveBeenCalled();
    expect(onFilesRejected).toHaveBeenCalledWith([bad]);
  });

  it("passes a matching file on and rejects nothing", () => {
    const onFilesSelected = vi.fn();
    const onFilesRejected = vi.fn();
    const { container } = render(
      <FileUpload accept=".csv" onFilesSelected={onFilesSelected} onFilesRejected={onFilesRejected} />,
    );
    const good = file("data.csv");
    drop(container.querySelector(".d2e-file-upload")!, [good]);

    expect(onFilesSelected).toHaveBeenCalledWith([good]);
    expect(onFilesRejected).not.toHaveBeenCalled();
  });

  it("checks only the first file when multiple is off", () => {
    const onFilesSelected = vi.fn();
    const onFilesRejected = vi.fn();
    const { container } = render(
      <FileUpload accept=".csv" onFilesSelected={onFilesSelected} onFilesRejected={onFilesRejected} />,
    );
    const good = file("data.csv");
    drop(container.querySelector(".d2e-file-upload")!, [good, file("slides.ppt")]);

    expect(onFilesSelected).toHaveBeenCalledWith([good]);
    expect(onFilesRejected).not.toHaveBeenCalled();
  });
});

describe("FileUploadItem", () => {
  it("shows the full name on hover", () => {
    render(<FileUploadItem name="a-very-long-file-name.csv" />);
    expect(screen.getByText("a-very-long-file-name.csv").getAttribute("title")).toBe(
      "a-very-long-file-name.csv",
    );
  });

  it("offers download for a stored file", () => {
    const onDownload = vi.fn();
    render(<FileUploadItem name="a.csv" status="complete" onDownload={onDownload} />);
    fireEvent.click(screen.getByRole("button", { name: "Download file" }));
    expect(onDownload).toHaveBeenCalledOnce();
  });

  it("renders the card variant with the icon in a tinted box", () => {
    const { container } = render(<FileUploadItem name="a.csv" variant="card" status="complete" />);
    expect(container.querySelector(".d2e-file-item--card")).not.toBeNull();
    expect(container.querySelector(".d2e-file-item__icon-box .d2e-file-item__icon")).not.toBeNull();
  });

  it("keeps the plain row by default", () => {
    const { container } = render(<FileUploadItem name="a.csv" />);
    expect(container.querySelector(".d2e-file-item--row")).not.toBeNull();
    expect(container.querySelector(".d2e-file-item__icon-box")).toBeNull();
  });

  it("orders the stored-file actions as tick, download, delete", () => {
    const { container } = render(
      <FileUploadItem name="a.csv" status="complete" onDownload={() => {}} onDelete={() => {}} />,
    );
    const actions = Array.from(container.querySelector(".d2e-file-item__actions")!.children);
    expect(actions[0].classList.contains("d2e-file-item__check")).toBe(true);
    expect(actions[1].getAttribute("aria-label")).toBe("Download file");
    expect(actions[2].getAttribute("aria-label")).toBe("Delete file");
  });

  it("greys out the remove button when removeDisabled is set", () => {
    const onRemove = vi.fn();
    render(<FileUploadItem name="a.csv" status="uploading" onRemove={onRemove} removeDisabled />);
    const button = screen.getByRole("button", { name: "Remove file" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(onRemove).not.toHaveBeenCalled();
  });

  it("hides download while uploading or after an error", () => {
    const { rerender } = render(<FileUploadItem name="a.csv" status="uploading" onDownload={() => {}} />);
    expect(screen.queryByRole("button", { name: "Download file" })).toBeNull();
    rerender(<FileUploadItem name="a.csv" status="error" onDownload={() => {}} />);
    expect(screen.queryByRole("button", { name: "Download file" })).toBeNull();
  });
});

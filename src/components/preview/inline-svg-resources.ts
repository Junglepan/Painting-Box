export function scopeSvgIds(svg: string, scope: string): string {
  const ids = new Map(Array.from(svg.matchAll(/\bid="([^"]+)"/g), ([, id]) => [id, `${scope}-${id}`]));
  return svg.replace(/([\w:-]+)="([^"]*)"/g, (attribute, name: string, value: string) => {
    if (name === "id") return `${name}="${ids.get(value) ?? value}"`;
    if ((name === "href" || name === "xlink:href") && value.startsWith("#")) {
      return `${name}="#${ids.get(value.slice(1)) ?? value.slice(1)}"`;
    }
    if (name === "href" || name === "xlink:href") return attribute;
    const scoped = value.replace(/url\(#([^)]*)\)/g, (reference, id: string) => (
      ids.has(id) ? `url(#${ids.get(id)})` : reference
    ));
    return `${name}="${scoped}"`;
  });
}

export async function waitForSvgResources(container: HTMLElement, signal: AbortSignal): Promise<void> {
  const fonts = new Map<string, string>();
  for (const text of container.querySelectorAll("text")) {
    const content = text.textContent ?? "";
    if (!content) continue;
    const style = getComputedStyle(text);
    const font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    fonts.set(font, (fonts.get(font) ?? "") + content);
  }
  const images = new Set(Array.from(container.querySelectorAll("image"), (image) => (
    image.getAttribute("href") ?? image.getAttribute("xlink:href") ?? ""
  )).filter(Boolean));

  await Promise.all([
    ...Array.from(fonts, async ([font, text]) => {
      const loaded = await document.fonts.load(font, text);
      if (loaded.length === 0) throw new Error("预览字体加载失败");
    }),
    ...Array.from(images, async (href) => {
      if (signal.aborted) return;
      const image = new Image();
      const cancel = () => { image.src = ""; };
      signal.addEventListener("abort", cancel, { once: true });
      try {
        image.src = href;
        await image.decode();
      } finally {
        signal.removeEventListener("abort", cancel);
      }
    }),
  ]);
}

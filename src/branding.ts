export const DEFAULT_APP_NAME = "村人A";

export function panelTitle(appName: string, title: string): string {
  return `${appName} - ${title}`;
}

export function modalTitle(appName: string, title: string): string {
  const value = panelTitle(appName, title);
  return value.length <= 45 ? value : value.slice(0, 45);
}

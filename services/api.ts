import AsyncStorage from "@react-native-async-storage/async-storage";

// region: --- Interface Definitions ---
export interface DoubanItem {
  id?: string;
  title: string;
  poster: string;
  rate?: string;
  year?: string;
}

export interface DoubanResponse {
  code: number;
  message: string;
  list: DoubanItem[];
}

export interface VideoDetail {
  id: string;
  title: string;
  poster: string;
  source: string;
  source_name: string;
  desc?: string;
  type?: string;
  year?: string;
  area?: string;
  director?: string;
  actor?: string;
  remarks?: string;
}

export interface SearchResult {
  id: number;
  title: string;
  poster: string;
  episodes: string[];
  source: string;
  source_name: string;
  class?: string;
  year: string;
  desc?: string;
  type_name?: string;
}

export interface Favorite {
  cover: string;
  title: string;
  source_name: string;
  total_episodes: number;
  search_title: string;
  year: string;
  save_time?: number;
}

export interface PlayRecord {
  title: string;
  source_name: string;
  cover: string;
  index: number;
  total_episodes: number;
  play_time: number;
  total_time: number;
  save_time: number;
  year: string;
}

export interface ApiSite {
  key: string;
  api: string;
  name: string;
  detail?: string;
}

export interface ServerConfig {
  SiteName: string;
  StorageType: "localstorage" | "redis" | string;
}

export class ApiError extends Error {
  public readonly status?: number;
  public readonly code?: string;
  public readonly details?: string;

  constructor(
    message: string,
    options: { status?: number; code?: string; details?: string } = {}
  ) {
    super(message);
    this.name = "ApiError";
    this.status = options.status;
    this.code = options.code;
    this.details = options.details;
  }
}

const DOUBAN_MOBILE_CDN = "https://m.douban.cmliussss.net";
const DOUBAN_MOVIE_CDN = "https://movie.douban.cmliussss.net";
const REQUEST_TIMEOUT = 10000;
const DOUBAN_RETRY_COUNT = 2;
const DOUBAN_RETRY_DELAY = 400;

type DoubanPayload = {
  code?: number;
  message?: string;
  list?: unknown[];
  items?: unknown[];
  subjects?: unknown[];
};

const asRecord = (value: unknown): Record<string, any> | null => {
  return value !== null && typeof value === "object"
    ? (value as Record<string, any>)
    : null;
};

export function normalizeDoubanResponse(payload: unknown): DoubanResponse {
  const data = asRecord(payload) as DoubanPayload | null;
  const rawList = data?.list || data?.items || data?.subjects;

  if (!Array.isArray(rawList)) {
    throw new ApiError("豆瓣响应格式无效", { code: "INVALID_DOUBAN_RESPONSE" });
  }

  const list: DoubanItem[] = rawList.flatMap((rawItem) => {
      const item = asRecord(rawItem);
      if (!item || !item.title) return [];

      const pic = asRecord(item.pic);
      const rating = asRecord(item.rating);
      const subtitle = typeof item.card_subtitle === "string" ? item.card_subtitle : "";
      const year = typeof item.year === "string"
        ? item.year
        : subtitle.match(/(\d{4})/)?.[1] || "";
      const rawRate = item.rate ?? rating?.value;

      return [{
        id: item.id ? String(item.id) : undefined,
        title: String(item.title),
        poster: String(item.poster || item.cover || pic?.normal || pic?.large || ""),
        rate: rawRate === undefined || rawRate === null ? "" : String(rawRate),
        year,
      } satisfies DoubanItem];
    });

  return {
    code: typeof data?.code === "number" ? data.code : 200,
    message: typeof data?.message === "string" ? data.message : "获取成功",
    list,
  };
}

export class API {
  public baseURL: string = "";

  // 会话恢复回调（由 authStore 注册），401 时自动重登并重试一次
  private sessionRestorer: (() => Promise<boolean>) | null = null;

  constructor(baseURL?: string) {
    if (baseURL) {
      this.baseURL = baseURL;
    }
  }

  public setBaseUrl(url: string) {
    this.baseURL = url;
  }

  public setSessionRestorer(restorer: (() => Promise<boolean>) | null) {
    this.sessionRestorer = restorer;
  }

  private async getRequestOptions(options: RequestInit = {}): Promise<RequestInit> {
    const headers = new Headers(options.headers || {});
    if (!headers.has("Accept")) {
      headers.set("Accept", "application/json");
    }

    // React Native fetch 不一定会像浏览器一样自动复用 Cookie。
    // 同时保留 credentials，兼容 Web 和原生平台的 Cookie 存储行为。
    const storedCookie = await AsyncStorage.getItem("authCookies");
    if (storedCookie && !headers.has("Cookie")) {
      headers.set("Cookie", storedCookie);
    }

    return {
      ...options,
      headers,
      credentials: "include",
    };
  }

  private async fetchWithOptions(url: string, options: RequestInit = {}): Promise<Response> {
    try {
      return await fetch(url, await this.getRequestOptions(options));
    } catch (error) {
      if (error instanceof ApiError) throw error;
      const message = error instanceof Error ? error.message : "网络请求失败";
      throw new ApiError(message, { code: "NETWORK_ERROR" });
    }
  }

  private async throwHttpError(response: Response): Promise<never> {
    let detail = "";
    try {
      const text = await response.text();
      if (text) {
        try {
          const payload = JSON.parse(text);
          const payloadRecord = asRecord(payload);
          detail = String(payloadRecord?.details || payloadRecord?.error || text.slice(0, 240));
        } catch {
          detail = text.slice(0, 240);
        }
      }
    } catch {
      // 保留状态码错误，响应体读取失败不应覆盖原始错误。
    }

    const suffix = detail ? `: ${detail}` : "";
    throw new ApiError(`HTTP error! status: ${response.status}${suffix}`, {
      status: response.status,
      code: `HTTP_${response.status}`,
      details: detail,
    });
  }

  private async _fetch(url: string, options: RequestInit = {}): Promise<Response> {
    if (!this.baseURL) {
      throw new Error("API_URL_NOT_SET");
    }

    const response = await this.fetchWithOptions(`${this.baseURL}${url}`, options);

    if (response.status === 401) {
      // 会话过期：自动重登后重试一次（登录接口本身除外，避免循环）
      if (this.sessionRestorer && !url.startsWith("/api/login")) {
        const restored = await this.sessionRestorer();
        if (restored) {
          const retryResponse = await this.fetchWithOptions(`${this.baseURL}${url}`, options);
          if (retryResponse.status === 401) {
            throw new ApiError("UNAUTHORIZED", { status: 401, code: "UNAUTHORIZED" });
          }
          if (!retryResponse.ok) {
            await this.throwHttpError(retryResponse);
          }
          return retryResponse;
        }
      }
      throw new ApiError("UNAUTHORIZED", { status: 401, code: "UNAUTHORIZED" });
    }

    if (!response.ok) {
      await this.throwHttpError(response);
    }

    return response;
  }

  async login(username?: string | undefined, password?: string): Promise<{ ok: boolean }> {
    const response = await this._fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });

    // 存储cookie到AsyncStorage
    const cookies = response.headers.get("Set-Cookie");
    if (cookies) {
      // 只保存 Cookie 名值对，避免把 Path/Expires 等属性拼进请求头。
      await AsyncStorage.setItem("authCookies", cookies.split(";")[0]);
    }

    return response.json();
  }

  async logout(): Promise<{ ok: boolean }> {
    const response = await this._fetch("/api/logout", {
      method: "POST",
    });
    await AsyncStorage.setItem("authCookies", '');
    return response.json();
  }

  async getServerConfig(): Promise<ServerConfig> {
    const response = await this._fetch("/api/server-config");
    return response.json();
  }

  async getFavorites(key?: string): Promise<Record<string, Favorite> | Favorite | null> {
    const url = key ? `/api/favorites?key=${encodeURIComponent(key)}` : "/api/favorites";
    const response = await this._fetch(url);
    return response.json();
  }

  async addFavorite(key: string, favorite: Omit<Favorite, "save_time">): Promise<{ success: boolean }> {
    const response = await this._fetch("/api/favorites", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key, favorite }),
    });
    return response.json();
  }

  async deleteFavorite(key?: string): Promise<{ success: boolean }> {
    const url = key ? `/api/favorites?key=${encodeURIComponent(key)}` : "/api/favorites";
    const response = await this._fetch(url, { method: "DELETE" });
    return response.json();
  }

  async getPlayRecords(): Promise<Record<string, PlayRecord>> {
    const response = await this._fetch("/api/playrecords");
    return response.json();
  }

  async savePlayRecord(key: string, record: Omit<PlayRecord, "save_time">): Promise<{ success: boolean }> {
    const response = await this._fetch("/api/playrecords", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key, record }),
    });
    return response.json();
  }

  async deletePlayRecord(key?: string): Promise<{ success: boolean }> {
    const url = key ? `/api/playrecords?key=${encodeURIComponent(key)}` : "/api/playrecords";
    const response = await this._fetch(url, { method: "DELETE" });
    return response.json();
  }

  async getSearchHistory(): Promise<string[]> {
    const response = await this._fetch("/api/searchhistory");
    return response.json();
  }

  async addSearchHistory(keyword: string): Promise<string[]> {
    const response = await this._fetch("/api/searchhistory", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ keyword }),
    });
    return response.json();
  }

  async deleteSearchHistory(keyword?: string): Promise<{ success: boolean }> {
    const url = keyword ? `/api/searchhistory?keyword=${keyword}` : "/api/searchhistory";
    const response = await this._fetch(url, { method: "DELETE" });
    return response.json();
  }

  getImageProxyUrl(imageUrl: string): string {
    return `${this.baseURL}/api/image-proxy?url=${encodeURIComponent(imageUrl)}`;
  }

  async getDoubanData(
    type: "movie" | "tv",
    tag: string,
    pageSize: number = 16,
    pageStart: number = 0
  ): Promise<DoubanResponse> {
    const errors: string[] = [];

    const cdnUrl = this.getDoubanCdnUrl(type, tag, pageSize, pageStart);
    if (cdnUrl) {
      try {
        return await this.fetchDoubanCdn(cdnUrl);
      } catch (error) {
        errors.push(this.formatError(error));
      }
    }

    const categoryUrl = this.getDoubanCategoryUrl(type, tag, pageSize, pageStart);
    if (categoryUrl) {
      try {
        const response = await this._fetch(categoryUrl);
        return normalizeDoubanResponse(await response.json());
      } catch (error) {
        if (this.isUnauthorized(error)) throw error;
        errors.push(this.formatError(error));
      }
    }

    try {
      const url = `/api/douban?type=${type}&tag=${encodeURIComponent(tag)}&pageSize=${pageSize}&pageStart=${pageStart}`;
      const response = await this._fetch(url);
      return normalizeDoubanResponse(await response.json());
    } catch (error) {
      if (this.isUnauthorized(error)) throw error;
      errors.push(this.formatError(error));
    }

    throw new ApiError("豆瓣数据源暂时不可用", {
      code: "DOUBAN_SOURCE_UNAVAILABLE",
      details: errors.join(" | "),
    });
  }

  private getDoubanCdnUrl(
    type: "movie" | "tv",
    tag: string,
    pageSize: number,
    pageStart: number
  ): string | null {
    if (tag === "top250") return null;

    if (type === "tv" && tag === "热门") {
      return `${DOUBAN_MOBILE_CDN}/rexxar/api/v2/subject/recent_hot/tv?start=${pageStart}&limit=${pageSize}&category=tv&type=tv`;
    }

    if (type === "tv" && tag === "综艺") {
      return `${DOUBAN_MOBILE_CDN}/rexxar/api/v2/subject/recent_hot/tv?start=${pageStart}&limit=${pageSize}&category=show&type=show`;
    }

    if (type === "movie" && tag === "热门") {
      return `${DOUBAN_MOBILE_CDN}/rexxar/api/v2/subject/recent_hot/movie?start=${pageStart}&limit=${pageSize}&category=热门&type=全部`;
    }

    return `${DOUBAN_MOVIE_CDN}/j/search_subjects?type=${type}&tag=${encodeURIComponent(tag)}&sort=recommend&page_limit=${pageSize}&page_start=${pageStart}`;
  }

  private getDoubanCategoryUrl(
    type: "movie" | "tv",
    tag: string,
    pageSize: number,
    pageStart: number
  ): string | null {
    if (tag === "top250") return null;

    let category = tag;
    let categoryType = tag;
    if (type === "tv" && tag === "热门") {
      category = "tv";
      categoryType = "tv";
    } else if (type === "tv" && tag === "综艺") {
      category = "show";
      categoryType = "show";
    } else if (type === "movie" && tag === "热门") {
      categoryType = "全部";
    } else if (type === "movie") {
      return null;
    }

    return `${this.baseURL}/api/douban/categories?kind=${type}&category=${encodeURIComponent(category)}&type=${encodeURIComponent(categoryType)}&limit=${pageSize}&start=${pageStart}`;
  }

  private async fetchDoubanCdn(url: string): Promise<DoubanResponse> {
    let lastError: unknown;

    for (let attempt = 0; attempt <= DOUBAN_RETRY_COUNT; attempt += 1) {
      try {
        return await this.fetchDoubanCdnOnce(url);
      } catch (error) {
        lastError = error;
        if (attempt >= DOUBAN_RETRY_COUNT || !this.isRetryableDoubanError(error)) {
          throw error;
        }
        await new Promise((resolve) => setTimeout(resolve, DOUBAN_RETRY_DELAY * (attempt + 1)));
      }
    }

    throw lastError instanceof Error ? lastError : new ApiError("豆瓣 CDN 请求失败");
  }

  private async fetchDoubanCdnOnce(url: string): Promise<DoubanResponse> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);
    try {
      const response = await fetch(url, {
        signal: controller.signal,
        headers: {
          Accept: "application/json, text/plain, */*",
          Referer: "https://movie.douban.com/",
        },
      });
      if (!response.ok) {
        await this.throwHttpError(response);
      }
      return normalizeDoubanResponse(await response.json());
    } catch (error) {
      if (error instanceof ApiError) throw error;
      if (error instanceof Error && error.name === "AbortError") {
        throw new ApiError("豆瓣 CDN 请求超时", { code: "DOUBAN_TIMEOUT" });
      }
      throw new ApiError(
        error instanceof Error ? error.message : "豆瓣 CDN 请求失败",
        { code: "DOUBAN_NETWORK_ERROR" }
      );
    } finally {
      clearTimeout(timeoutId);
    }
  }

  private isRetryableDoubanError(error: unknown): boolean {
    if (!(error instanceof ApiError)) return true;
    if (error.code === "DOUBAN_TIMEOUT" || error.code === "DOUBAN_NETWORK_ERROR") return true;
    return error.status === 429 || (error.status !== undefined && error.status >= 500);
  }

  private isUnauthorized(error: unknown): boolean {
    return error instanceof ApiError && error.code === "UNAUTHORIZED";
  }

  private formatError(error: unknown): string {
    if (error instanceof ApiError) {
      return error.details ? `${error.message} (${error.details})` : error.message;
    }
    return error instanceof Error ? error.message : String(error);
  }

  async searchVideos(query: string): Promise<{ results: SearchResult[] }> {
    const url = `/api/search?q=${encodeURIComponent(query)}`;
    const response = await this._fetch(url);
    return response.json();
  }

  async searchVideo(query: string, resourceId: string, signal?: AbortSignal): Promise<{ results: SearchResult[] }> {
    const url = `/api/search/one?q=${encodeURIComponent(query)}&resourceId=${encodeURIComponent(resourceId)}`;
    const response = await this._fetch(url, { signal });
    const { results } = await response.json();
    return { results: results.filter((item: any) => item.title === query )};
  }

  async getResources(signal?: AbortSignal): Promise<ApiSite[]> {
    const url = `/api/search/resources`;
    const response = await this._fetch(url, { signal });
    return response.json();
  }

  async getVideoDetail(source: string, id: string): Promise<VideoDetail> {
    const url = `/api/detail?source=${source}&id=${id}`;
    const response = await this._fetch(url);
    return response.json();
  }
}

// 默认实例
export let api = new API();

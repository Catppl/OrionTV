jest.mock("@react-native-async-storage/async-storage", () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(),
    setItem: jest.fn(),
    removeItem: jest.fn(),
  },
}));

import { API, normalizeDoubanResponse } from "../api";

describe("normalizeDoubanResponse", () => {
  it("normalizes the current MoonTV list response", () => {
    expect(
      normalizeDoubanResponse({
        code: 200,
        message: "获取成功",
        list: [{ id: "1", title: "示例剧集", poster: "poster.jpg", rate: "8.5", year: "2025" }],
      })
    ).toEqual({
      code: 200,
      message: "获取成功",
      list: [{ id: "1", title: "示例剧集", poster: "poster.jpg", rate: "8.5", year: "2025" }],
    });
  });

  it("normalizes the CDN items response", () => {
    expect(
      normalizeDoubanResponse({
        items: [
          {
            id: 2,
            title: "示例电影",
            pic: { normal: "normal.jpg" },
            rating: { value: 9.1 },
            card_subtitle: "2024 / 中国大陆",
          },
        ],
      })
    ).toEqual({
      code: 200,
      message: "获取成功",
      list: [{ id: "2", title: "示例电影", poster: "normal.jpg", rate: "9.1", year: "2024" }],
    });
  });

  it("rejects responses without a supported list field", () => {
    expect(() => normalizeDoubanResponse({ ok: true })).toThrow("豆瓣响应格式无效");
  });

  it("retries a temporary CDN failure before returning data", async () => {
    const fetchMock = jest.spyOn(global, "fetch")
      .mockResolvedValueOnce({
        ok: false,
        status: 503,
        text: async () => "temporary unavailable",
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          items: [{ id: 3, title: "重试成功", pic: { normal: "poster.jpg" } }],
        }),
      } as Response);

    await expect(new API("https://moontv.example").getDoubanData("tv", "热门", 20, 0))
      .resolves.toMatchObject({ list: [{ id: "3", title: "重试成功" }] });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    fetchMock.mockRestore();
  });
});

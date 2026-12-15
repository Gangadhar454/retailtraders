import OpenGraphImage from "../opengraph-image";

export const revalidate = 300;

export async function GET() {
  const imageResponse = await OpenGraphImage();
  const buffer = await imageResponse.arrayBuffer();

  return new Response(buffer, {
    status: 200,
    headers: {
      "Content-Type": "image/png",
      "Content-Length": String(buffer.byteLength),
      "Cache-Control": "public, max-age=300, s-maxage=300, stale-while-revalidate=600",
    },
  });
}

import { NextResponse, type NextRequest } from 'next/server';

/**
 * 将当前路径写入请求头，供 `(app)/layout.tsx` 生成 `?next=` 回跳地址。
 * 认证本身仍在布局的服务端守卫里完成（不在 Edge 里连数据库）。
 */
export function middleware(request: NextRequest) {
  const headers = new Headers(request.headers);
  headers.set('x-pathname', `${request.nextUrl.pathname}${request.nextUrl.search}`);
  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico).*)'],
};

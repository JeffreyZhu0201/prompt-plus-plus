import type { DefaultSession } from 'next-auth';

/** Auth.js 类型增强：会话里带业务用户 id 与头像色。 */
declare module 'next-auth' {
  interface Session {
    user: {
      id: string;
      avatarColor?: string;
    } & DefaultSession['user'];
  }

  interface User {
    id: string;
    avatarColor?: string;
  }
}

declare module '@auth/core/jwt' {
  interface JWT {
    id?: string;
    avatarColor?: string;
  }
}

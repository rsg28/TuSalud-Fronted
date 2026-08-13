import AsyncStorage from '@react-native-async-storage/async-storage';

const TOKEN_KEY = '@tusalud:token';
const USER_KEY = '@tusalud:user';
/** Tras un 404 en logout, no volver a llamar al endpoint hasta nuevo login. */
const LOGOUT_API_KEY = '@tusalud:logout_api';

export const storage = {
  getToken: () => AsyncStorage.getItem(TOKEN_KEY),
  setToken: (token: string) => AsyncStorage.setItem(TOKEN_KEY, token),
  removeToken: async () => {
    await AsyncStorage.removeItem(TOKEN_KEY);
    await AsyncStorage.removeItem(USER_KEY);
  },
  getLogoutApiAvailable: () => AsyncStorage.getItem(LOGOUT_API_KEY),
  setLogoutApiAvailable: (available: boolean) =>
    AsyncStorage.setItem(LOGOUT_API_KEY, available ? '1' : '0'),
  clearLogoutApiFlag: () => AsyncStorage.removeItem(LOGOUT_API_KEY),
  getUser: async () => {
    const userStr = await AsyncStorage.getItem(USER_KEY);
    return userStr ? JSON.parse(userStr) : null;
  },
  setUser: (user: any) =>
    AsyncStorage.setItem(USER_KEY, JSON.stringify(user)),
};

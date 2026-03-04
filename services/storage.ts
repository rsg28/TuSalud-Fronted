import AsyncStorage from '@react-native-async-storage/async-storage';

const TOKEN_KEY = '@tusalud:token';
const USER_KEY = '@tusalud:user';

export const storage = {
  getToken: () => AsyncStorage.getItem(TOKEN_KEY),
  setToken: (token: string) => AsyncStorage.setItem(TOKEN_KEY, token),
  removeToken: async () => {
    await AsyncStorage.removeItem(TOKEN_KEY);
    await AsyncStorage.removeItem(USER_KEY);
  },
  getUser: async () => {
    const userStr = await AsyncStorage.getItem(USER_KEY);
    return userStr ? JSON.parse(userStr) : null;
  },
  setUser: (user: any) =>
    AsyncStorage.setItem(USER_KEY, JSON.stringify(user)),
};

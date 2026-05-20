import React, { createContext, useContext, useState, ReactNode, useEffect } from 'react';
import { storage } from '@/services/storage';

type UserType = 'vendedor' | 'cliente' | 'manager' | 'paciente' | null;

interface User {
  id: number;
  nombre_usuario: string;
  email: string;
  nombre_completo: string;
  telefono?: string;
  dni?: string | null;
  ruc?: string;
  tipo_ruc?: string;
  fecha_nacimiento?: string | null;
  sexo?: 'HOMBRE' | 'MUJER' | null;
  direccion?: string | null;
  empresa_id?: number | null;
  rol: UserType;
}

interface UserContextType {
  userType: UserType;
  user: User | null;
  setUserType: (type: UserType) => void;
  setUser: (user: User | null) => void;
  isVendedor: boolean;
  isCliente: boolean;
  isManager: boolean;
  isPaciente: boolean;
}

const UserContext = createContext<UserContextType | undefined>(undefined);

export function UserProvider({ children }: { children: ReactNode }) {
  const [userType, setUserType] = useState<UserType>(null);
  const [user, setUserState] = useState<User | null>(null);

  // Cargar usuario del almacenamiento al iniciar
  useEffect(() => {
    const loadUser = async () => {
      try {
        const storedUser = await storage.getUser();
        if (storedUser) {
          setUserState(storedUser);
          setUserType(storedUser.rol);
        }
      } catch (error) {
        console.error('Error al cargar usuario:', error);
      }
    };
    loadUser();
  }, []);

  const setUser = (newUser: User | null) => {
    setUserState(newUser);
    if (newUser) {
      setUserType(newUser.rol);
      storage.setUser(newUser);
    } else {
      setUserType(null);
      storage.removeToken();
    }
  };

  const isVendedor = userType === 'vendedor';
  /** Incluye user.rol por si userType y sesión restaurada desincronizan un instante. */
  const isCliente = userType === 'cliente' || user?.rol === 'cliente';
  const isManager = userType === 'manager';
  const isPaciente = userType === 'paciente' || user?.rol === 'paciente';

  return (
    <UserContext.Provider value={{ userType, user, setUserType, setUser, isVendedor, isCliente, isManager, isPaciente }}>
      {children}
    </UserContext.Provider>
  );
}

export function useUser() {
  const context = useContext(UserContext);
  if (context === undefined) {
    throw new Error('useUser must be used within a UserProvider');
  }
  return context;
}

import React, { createContext, useContext, useState, useEffect } from 'react';
import { apiRequest } from '../api';

const AuthContext = createContext(undefined);

function getStoredToken() {
  return localStorage.getItem('anmol_token') || sessionStorage.getItem('anmol_token');
}

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(getStoredToken);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const fetchMe = async () => {
      if (!token) {
        setIsLoading(false);
        return;
      }
      try {
        const data = await apiRequest('/auth/me');
        setUser(data.user);
      } catch {
        localStorage.removeItem('anmol_token');
        sessionStorage.removeItem('anmol_token');
        setToken(null);
        setUser(null);
      } finally {
        setIsLoading(false);
      }
    };
    fetchMe();
  }, [token]);

  const saveLogin = (data, rememberMe = true) => {
    localStorage.removeItem('anmol_token');
    sessionStorage.removeItem('anmol_token');
    if (rememberMe) {
      localStorage.setItem('anmol_token', data.token);
    } else {
      sessionStorage.setItem('anmol_token', data.token);
    }
    setToken(data.token);
    setUser(data.user);
    return data.user;
  };

  const updateUser = (nextUser) => {
    setUser((prev) => ({ ...(prev || {}), ...nextUser }));
  };

  const logout = async () => {
    try {
      if (getStoredToken()) {
        await apiRequest('/auth/logout', { method: 'POST' });
      }
    } catch {
      // Ignore network/expired errors during logout
    } finally {
      localStorage.removeItem('anmol_token');
      sessionStorage.removeItem('anmol_token');
      setToken(null);
      setUser(null);
    }
  };

  return (
    <AuthContext.Provider value={{ user, token, saveLogin, updateUser, logout, isLoading }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
};

import axios from "axios";

export async function fetchAuthenticatedUser(token: string) {
  const { data } = await axios.get(`${process.env.BACKEND_URL}/users/me`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  return data;
}

import { BrowserRouter, Route, Routes } from 'react-router-dom'
import Phone from './pages/Phone'
import Screen from './pages/Screen'
import Room from './pages/Room'

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Phone />} />
        <Route path="/screen" element={<Screen />} />
        <Route path="/room" element={<Room />} />
      </Routes>
    </BrowserRouter>
  )
}
